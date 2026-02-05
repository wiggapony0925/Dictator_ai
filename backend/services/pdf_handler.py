import fitz  # PyMuPDF
import re
from log import get_logger

logger = get_logger("PDFHandler")

def extract_sentences_with_coordinates(file_path, header_margin=0, footer_margin=0):
    """
    Extracts text from a PDF, splitting it into sentences while preserving 
    precise bounding box coordinates for each sentence.
    
    Args:
        file_path (str): Path to the PDF.
        header_margin (float): Top margin to ignore.
        footer_margin (float): Bottom margin to ignore.

    Returns:
        list[dict]: List of segments (sentences), each with 'text' and 'bbox'.
    """
    doc = fitz.open(file_path)
    segments = []
    
    # Common abbreviations to avoid false positive sentence splits
    abbreviations = {
        "mr.", "mrs.", "ms.", "dr.", "prof.", "sr.", "jr.", "vs.", "fig.", 
        "al.", "e.g.", "i.e.", "st.", "co.", "inc.", "ltd."
    }

    logger.info(f"Processing PDF: {file_path} | Pages: {len(doc)}")

    for page_num, page in enumerate(doc, start=1):
        page_width, page_height = page.rect.width, page.rect.height
        
        # Get all words: (x0, y0, x1, y1, text, block_no, line_no, word_no)
        # sort=True ensures reading order
        words = page.get_text("words", sort=True)
        
        current_sentence_words = []
        current_sentence_text = [] # List of strings to join
        
        def finalize_segment():
            if not current_sentence_words:
                return
            
            # Calculate bbox for the whole sentence
            # x0 is min of all x0, y0 is min of all y0, etc.
            xs0 = [w[0] for w in current_sentence_words]
            ys0 = [w[1] for w in current_sentence_words]
            xs1 = [w[2] for w in current_sentence_words]
            ys1 = [w[3] for w in current_sentence_words]
            
            bbox = [min(xs0), min(ys0), max(xs1), max(ys1)]
            
            # Reconstruct text
            full_text = " ".join(current_sentence_text).strip()
            
            # Filter out empty or super short noise
            if len(full_text) > 1:
                segments.append({
                    "text": full_text,
                    "page": page_num,
                    "bbox": bbox,
                    "words": [{
                        "text": w[4], 
                        "bbox": [w[0], w[1], w[2], w[3]]
                    } for w in current_sentence_words]
                })

        for i, w in enumerate(words):
            x0, y0, x1, y1, text, block_no, line_no, word_no = w
            
            # Filter Header/Footer
            if y0 < header_margin or y1 > (page_height - footer_margin):
                continue
                
            # Check for block change (paragraph break) - Force segment end
            if current_sentence_words:
                prev_block = current_sentence_words[-1][5]
                if block_no != prev_block:
                    finalize_segment()
                    current_sentence_words = []
                    current_sentence_text = []

            # Add word to current accumulator
            current_sentence_words.append(w)
            current_sentence_text.append(text)
            
            # Check for sentence ending punctuation
            # Logic: Ends with [.!?] AND isn't an abbreviation
            clean_text = text.lower().strip()
            if text.endswith(('.', '?', '!')):
                if clean_text not in abbreviations:
                    # Look ahead check: if next word is lowercase, might not be end of sentence?
                    # (Optional, but "First. second" vs "item 1. item 2" is hard)
                    # For now, punctuation + exclusion list is a good 90% solution.
                    finalize_segment()
                    current_sentence_words = []
                    current_sentence_text = []

        # Finalize any remaining text on the page
        finalize_segment()

    logger.info(f"Extraction complete. Found {len(segments)} segments.")
    return segments