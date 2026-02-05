import os
from flask import Flask, request, jsonify, send_from_directory
from flask_cors import CORS
from werkzeug.utils import secure_filename
from services.pdf_handler import extract_sentences_with_coordinates
from services.tts_handler import convert_text_to_speech
from dotenv import load_dotenv
import traceback
from log import logger, register_request_logger, print_start_banner

load_dotenv()

app = Flask(__name__, static_folder='static/dist', static_url_path='/')
CORS(app)
register_request_logger(app)
app.config['UPLOAD_FOLDER'] = 'uploads'
app.config['MAX_CONTENT_LENGTH'] = 16 * 1024 * 1024  # 16MB max limit

# Ensure upload directory exists
os.makedirs(app.config['UPLOAD_FOLDER'], exist_ok=True)

@app.route('/uploads/<filename>')
def uploaded_file(filename):
    return send_from_directory(app.config['UPLOAD_FOLDER'], filename)

@app.route('/static/audio/<filename>')
def serve_audio(filename):
    return send_from_directory('static/audio', filename)

@app.route('/convert', methods=['POST'])
def convert():
    if 'file' not in request.files:
        return jsonify({"error": "No file part"}), 400
    
    file = request.files['file']
    if file.filename == '':
        return jsonify({"error": "No selected file"}), 400
    
    if file and file.filename.endswith('.pdf'):
        try:
            filename = secure_filename(file.filename)
            filepath = os.path.join(app.config['UPLOAD_FOLDER'], filename)
            file.save(filepath)

            # 1. Extract Text with Coordinates
            logger.info(f"Processing PDF conversion for: {filename}")
            raw_segments = extract_sentences_with_coordinates(filepath)
            
            # 2. Add IDs to segments
            segments = [{"id": i, **seg} for i, seg in enumerate(raw_segments)]
            
            # Return JSON structure for the frontend
            return jsonify({
                "success": True, 
                "pdf_url": f"/uploads/{filename}",
                "segments": segments
            })

        except Exception as e:
            logger.error(f"Convert Error: {str(e)}")
            logger.debug(traceback.format_exc())
            return jsonify({"error": str(e)}), 500
            
    return jsonify({"error": "Invalid file format. Please upload a PDF."}), 400

from services.ai_handler import summarize_pdf

@app.route('/speak', methods=['POST'])
def speak():
    data = request.json
    text = data.get('text')
    voice = data.get('voice', 'alloy')
    speed = float(data.get('speed', 1.0))
    model = data.get('model', 'tts-1')
    
    logger.info(f"Speak Request: Voice={voice}, Speed={speed}, Model={model}, TextLen={len(text) if text else 0}")
    
    # Get API key from header (User must provide it in Settings)
    api_key = request.headers.get('X-OpenAI-Key')
    
    if not text:
        return jsonify({"error": "No text provided"}), 400
    if not api_key:
        return jsonify({"error": "API Key missing"}), 401
        
    try:
        # Generate audio for this specific segment
        audio_filename, alignment = convert_text_to_speech(text, api_key, voice, speed, model)
        audio_url = f"/static/audio/{audio_filename}"
        
        # Serialize alignment data (convert Pydantic objects or dicts to list of dicts)
        # OpenAI V1 objects usually have .to_dict() or just attributes
        # Safest way:
        serialized_alignment = []
        for w in alignment:
            # Check if it's a dict or object
            if isinstance(w, dict):
                serialized_alignment.append(w)
            else:
                serialized_alignment.append({
                    "word": getattr(w, "word", ""),
                    "start": getattr(w, "start", 0),
                    "end": getattr(w, "end", 0)
                })

        return jsonify({
            "audio_url": audio_url,
            "alignment": serialized_alignment
        })
    except Exception as e:
        logger.error(f"Speak API Error: {str(e)}")
        # log traceback using logger (logging handles multiline automatically if configured, or just iterate)
        logger.debug(traceback.format_exc())
        return jsonify({"error": str(e), "traceback": traceback.format_exc()}), 500

@app.route('/summarize', methods=['POST'])
def summarize():
    data = request.json
    filename = data.get('filename')
    
    # Clean up filename (remove /uploads/ prefix if present)
    if filename.startswith('/uploads/'):
        filename = filename.replace('/uploads/', '')

    filepath = os.path.join(app.config['UPLOAD_FOLDER'], filename)
    api_key = request.headers.get('X-OpenAI-Key')
    
    logger.info(f"Summarize Request: File={filename}")

    if not filename or not os.path.exists(filepath):
        return jsonify({"error": "File not found"}), 404
    if not api_key:
        return jsonify({"error": "API Key missing"}), 401

    try:
        summary_markdown = summarize_pdf(filepath, api_key)
        return jsonify({"summary": summary_markdown})
    except Exception as e:
        logger.error(f"Summarize API Error: {str(e)}")
        logger.debug(traceback.format_exc())
        return jsonify({"error": str(e)}), 500

@app.route('/healthz')
def health_check():
    return jsonify({"status": "healthy"}), 200

@app.route('/', defaults={'path': ''})
@app.route('/<path:path>')
def serve(path):
    if path != "" and os.path.exists(app.static_folder + '/' + path):
        return send_from_directory(app.static_folder, path)
    else:
        return send_from_directory(app.static_folder, 'index.html')

if __name__ == '__main__':
    print_start_banner()
    port = int(os.environ.get("PORT", 5000))
    app.run(debug=True, host='0.0.0.0', port=port)
