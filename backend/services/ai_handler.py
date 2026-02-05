from openai import OpenAI
from log import logger
from services.pdf_handler import extract_sentences_with_coordinates

def summarize_pdf(file_path, api_key):
    """
    Summarizes the content of a PDF file using OpenAI.
    """
    logger.info("Starting PDF Summarization...")
    
    # 1. Extract text from PDF
    # We reuse the existing extraction logic but just want the text
    segments = extract_sentences_with_coordinates(file_path)
    full_text = "\n\n".join([seg["text"] for seg in segments])
    
    # Truncate if too long (simple safety, though 4o-mini context is large)
    # Using a rough character limit (e.g. 100k chars) to avoid massive costs/errors
    if len(full_text) > 100000:
        full_text = full_text[:50000] # Limit tokens roughly
    
    logger.info(f"Extracted {len(full_text)} chars for summary.")

    client = OpenAI(api_key=api_key)
    
    prompt = (
        "You are an expert summarizer. Please read the following text and provide a comprehensive "
        "summary of the key points in Markdown format. Use bullet points, bold headers, "
        "and clear structure. The goal is to provide a study guide style summary.\n\n"
        f"TEXT:\n{full_text}"
    )

    try:
        try:
            response = client.chat.completions.create(
                model="gpt-4o-mini",
                messages=[
                    {"role": "system", "content": "You are a helpful assistant."},
                    {"role": "user", "content": prompt}
                ]
            )
            return response.choices[0].message.content
        except Exception as e:
            logger.warning(f"gpt-4o-mini failed, falling back to gpt-3.5-turbo. Error: {e}")
            response = client.chat.completions.create(
                model="gpt-3.5-turbo",
                messages=[
                    {"role": "system", "content": "You are a helpful assistant."},
                    {"role": "user", "content": prompt}
                ]
            )
            return response.choices[0].message.content

    except Exception as e:
        logger.error(f"Summary Generation Failed: {e}")
        # Try to log detailed OpenAI error if possible
        if hasattr(e, 'body') and e.body:
             logger.error(f"OpenAI Error Body: {e.body}")
        
        import traceback
        logger.error(traceback.format_exc())
        raise e
