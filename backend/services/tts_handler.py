from openai import OpenAI
import os
import uuid
import logging
from log import logger

def convert_text_to_speech(text, api_key, voice="alloy", speed=1.0, model="tts-1"):
    """
    Converts text to speech using OpenAI API with customizable options.
    """
    client = OpenAI(api_key=api_key)
    
    try:
        logger.info(f"Generating TTS for text: '{text[:50]}...' [Voice: {voice}, Speed: {speed}, Model: {model}]")
        # 1. Generate Audio
        response = client.audio.speech.create(
            model=model,
            voice=voice,
            input=text,
            speed=speed
        )
        logger.info("TTS audio generated successfully.")
        
        # Save to a file
        filename = f"{uuid.uuid4()}.mp3"
        filepath = os.path.join("static/audio", filename)
        os.makedirs("static/audio", exist_ok=True)
        
        # Save the audio file
        with open(filepath, "wb") as f:
            f.write(response.content)
            
        # 2. Generate Alignment (Timestamps) using Whisper
        # We reopen the file we just saved to send it back
        try:
            with open(filepath, "rb") as audio_file:
                transcript = client.audio.transcriptions.create(
                    model="whisper-1",
                    file=audio_file,
                    response_format="verbose_json",
                    timestamp_granularities=["word"]
                )
            # transcript.words is the list of word objects with timestamps
            alignment = transcript.words
        except Exception as e:
            print(f"Whisper Alignment Failed: {e}")
            alignment = []

        return filename, alignment
        
    except Exception as e:
        print(f"Error calling OpenAI API: {e}")
        raise e
