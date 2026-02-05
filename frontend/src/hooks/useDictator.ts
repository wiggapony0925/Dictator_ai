import { useState, useRef, useEffect, useCallback } from 'react';
import axios from 'axios';
import type { Segment, ConvertResponse } from '../types';
import { handleApiError } from '../utils/errorHandler';

export const useDictator = () => {
    const [apiKey, setApiKey] = useState('');
    const [file, setFile] = useState<File | null>(null);
    const [segments, setSegments] = useState<Segment[]>([]);
    const [pdfUrl, setPdfUrl] = useState('');
    const [currentSegmentIndex, setCurrentSegmentIndex] = useState(-1);
    const [isPlaying, setIsPlaying] = useState(false);
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const [hasStartedReading, setHasStartedReading] = useState(false);

    // Settings State
    const [voice, setVoice] = useState('alloy');
    const [speed, setSpeed] = useState(1.0);
    const [modelStrategy, setModelStrategy] = useState<'auto' | 'quality' | 'standard' | 'mini'>('auto');

    const audioRef = useRef<HTMLAudioElement>(new Audio());

    const latestSegmentIndexRef = useRef<number>(-1);

    // Load Settings from LocalStorage
    useEffect(() => {
        const storedKey = localStorage.getItem('openai_api_key');
        if (storedKey) setApiKey(storedKey);

        const storedVoice = localStorage.getItem('dictator_voice');
        if (storedVoice) setVoice(storedVoice);

        const storedSpeed = localStorage.getItem('dictator_speed');
        if (storedSpeed) setSpeed(parseFloat(storedSpeed));
    }, []);

    // Save Settings when changed
    useEffect(() => {
        if (apiKey) localStorage.setItem('openai_api_key', apiKey);
    }, [apiKey]);

    useEffect(() => {
        localStorage.setItem('dictator_voice', voice);
    }, [voice]);

    useEffect(() => {
        localStorage.setItem('dictator_speed', speed.toString());
    }, [speed]);


    // Convert Document Logic (Reusable)
    const processFile = async (fileToProcess: File) => {
        setIsLoading(true);
        setError(null);

        const formData = new FormData();
        formData.append('file', fileToProcess);

        try {
            const res = await axios.post<ConvertResponse>('/convert', formData, {
                headers: { 'Content-Type': 'multipart/form-data' },
            });

            if (res.data.success) {
                setSegments(res.data.segments);
                setPdfUrl(res.data.pdf_url);
                setCurrentSegmentIndex(-1);
            } else {
                setError(res.data.error || 'Conversion unknown error');
            }
        } catch (err: unknown) {
            setError(handleApiError(err));
        } finally {
            setIsLoading(false);
        }
    };

    // Handle file selection & Auto-Read
    const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        if (e.target.files && e.target.files.length > 0) {
            const selectedFile = e.target.files[0];
            setFile(selectedFile);

            // Immediate Preview
            const objectUrl = URL.createObjectURL(selectedFile);
            setPdfUrl(objectUrl);

            // Reset state
            setSegments([]);
            setCurrentSegmentIndex(-1);
            setHasStartedReading(false); // Reset button state
            setError(null);
            clearCache();

            // Auto-Read Trigger
            processFile(selectedFile);
        }
    };

    // Manual Trigger (keep for reliability/retry if needed)
    const handleConvert = (e: React.FormEvent) => {
        e.preventDefault();
        if (file) {
            setHasStartedReading(false); // Reset if re-converting manually
            processFile(file);
        }
    };

    // Logic to determine model based on strategy and file size/segment count
    const getModel = useCallback(() => {
        if (modelStrategy === 'quality') return 'tts-1-hd';
        if (modelStrategy === 'standard') return 'tts-1';
        if (modelStrategy === 'mini') return 'gpt-4o-mini-tts';

        // Auto: "Super big pdf" -> Best model (tts-1-hd), "One page" -> Cheap/Fast (gpt-4o-mini-tts)
        // Heuristic: > 30 segments = HD, else Mini.
        return segments.length > 30 ? 'tts-1-hd' : 'gpt-4o-mini-tts';
    }, [modelStrategy, segments]);

    // --- Smart Caching & Prefetching Logic ---
    const [currentWord, setCurrentWord] = useState<any | null>(null); // Type: WordAlignment | null
    const [alignmentMap, setAlignmentMap] = useState<Map<number, any[]>>(new Map()); // SegmentID -> Alignment

    const audioCache = useRef<Map<string, string>>(new Map()); // Key -> AudioURL
    const activeRequests = useRef<Map<string, Promise<string>>>(new Map()); // Key -> Promise<AudioURL>
    const requestControllers = useRef<Map<string, AbortController>>(new Map()); // Key -> AbortController

    const requestFrameRef = useRef<number | undefined>(undefined);

    // Generate strict cache key based on segment and settings
    // NOTE: We do NOT include speed in the key anymore. We request 1.0x from backend.
    const getCacheKey = useCallback((index: number, v: string, m: string) => {
        return `${index}-${v}-${m}`;
    }, []);

    // Clear all caches (used on file change or reset)
    const clearCache = useCallback(() => {
        // Abort all pending
        requestControllers.current.forEach(ctrl => ctrl.abort());
        requestControllers.current.clear();

        // Revoke URLs to free memory
        audioCache.current.forEach(url => URL.revokeObjectURL(url));
        audioCache.current.clear();
        activeRequests.current.clear();
    }, []);

    // Fetch Audio (Cached or Network)
    const fetchAudio = useCallback(async (index: number): Promise<string> => {
        const text = segments[index].text;
        const model = getModel();
        // Use generic key (no speed)
        const key = getCacheKey(index, voice, model);

        // 1. Check Memory Cache
        if (audioCache.current.has(key)) {
            return audioCache.current.get(key)!;
        }

        // 2. Check Pending Requests (Deduplicate)
        if (activeRequests.current.has(key)) {
            return activeRequests.current.get(key)!;
        }

        // 3. Network Request
        const controller = new AbortController();
        requestControllers.current.set(key, controller);

        const promise = (async () => {
            try {
                // Request speed 1.0 ALWAYS, handle real speed client-side
                const res = await axios.post('/speak',
                    { text, voice, speed: 1.0, model },
                    {
                        headers: { 'X-OpenAI-Key': apiKey },
                        signal: controller.signal
                    }
                );

                const url = res.data.audio_url;
                const alignment = res.data.alignment; // Store this

                // Update alignment map
                if (alignment) {
                    setAlignmentMap(prev => new Map(prev).set(index, alignment));
                }

                // Cache Success
                audioCache.current.set(key, url);
                return url;
            } finally {
                // Cleanup Pending State
                activeRequests.current.delete(key);
                requestControllers.current.delete(key);
            }
        })();

        activeRequests.current.set(key, promise);
        return promise;
    }, [segments, voice, getModel, apiKey, getCacheKey]);

    // ... (Cleanup effect) ...

    // Play a specific segment
    const playSegment = useCallback(async (index: number, startTime: number = 0) => {
        if (index < 0 || index >= segments.length) return;

        // STOP PREVIOUS AUDIO INSTANTLY
        audioRef.current.pause();
        audioRef.current.currentTime = 0;
        if (requestFrameRef.current !== undefined) {
            cancelAnimationFrame(requestFrameRef.current);
        }

        setHasStartedReading(true);
        latestSegmentIndexRef.current = index; // Update intended target
        setCurrentSegmentIndex(index);
        setIsPlaying(true);
        setCurrentWord(null);

        try {
            // Fetch Current (Fast if cached/prefetched)
            const audioUrl = await fetchAudio(index);

            // STATE CHECK: Ensure user hasn't skipped/paused while loading
            // If the user clicked another segment while we were fetching this one, ABORT playback.
            if (index !== latestSegmentIndexRef.current) return;

            // Also check if user decided to pause/reset while loading
            if (!hasStartedReading && latestSegmentIndexRef.current === -1) return;

            audioRef.current.src = audioUrl;
            audioRef.current.currentTime = startTime;

            // Error Handler
            const errorHandler = () => {
                console.error("Audio Load Error");
                setError("Audio Error: Failed to load.");
                setIsPlaying(false);
            };
            audioRef.current.addEventListener('error', errorHandler, { once: true });

            const playPromise = audioRef.current.play();
            if (playPromise !== undefined) {
                playPromise.catch((err: unknown) => {
                    audioRef.current.removeEventListener('error', errorHandler);
                    if (err instanceof Error && err.name !== 'AbortError') {
                        // Only report if we actually expected to be playing this segment
                        // And verify we are STILL supposed to be playing it
                        if (index === latestSegmentIndexRef.current) {
                            console.error("Playback failed:", err);
                        }
                    }
                });
            }

            // Start Word Tracking Loop
            const trackWord = () => {
                if (!audioRef.current.paused) {
                    const currentTime = audioRef.current.currentTime;
                    // Find active word in alignment
                    // Note: Alignment timestamps are based on original speed (1.0). 
                    // Since backend returns audio at 1.0 and we set playbackRate, currentTime is correct relative to audio file.
                    const segmentAlignment = alignmentMap.get(index);
                    if (segmentAlignment) {
                        const match = segmentAlignment.find(w => currentTime >= w.start && currentTime <= w.end);
                        if (match) setCurrentWord(match);
                    }
                    requestFrameRef.current = requestAnimationFrame(trackWord);
                }
            };
            trackWord();


            // *** PREFETCH NEXT SEGMENTS ***
            // Prefetch next 2 segments to ensure buffer against network latency
            if (index + 1 < segments.length) fetchAudio(index + 1).catch(() => { });
            if (index + 2 < segments.length) fetchAudio(index + 2).catch(() => { });

        } catch (err: unknown) {
            if (axios.isCancel(err)) {
                // Ignore
            } else {
                console.error("Audio fetch error:", err);
                setError(handleApiError(err));
                setIsPlaying(false);
            }
        }
    }, [segments, fetchAudio, hasStartedReading, alignmentMap]); // Added alignmentMap dependency

    // Helper to Seek to Word
    const playSegmentWord = useCallback(async (segmentIndex: number, wordIndex: number) => {
        // Handle alignment check and playback
        let align = alignmentMap.get(segmentIndex);
        if (!align) {
            // Fetch just in case, but we can't play precise immediately if not cached.
            try {
                await fetchAudio(segmentIndex);
                // Try to get again? No, state update pending.
                // Fallback: play from 0
                playSegment(segmentIndex, 0);
            } catch (e) { console.error(e) }
        } else {
            const startTime = align[wordIndex]?.start || 0;
            playSegment(segmentIndex, startTime);
        }
    }, [fetchAudio, alignmentMap, playSegment]);

    // Reset State Helper
    const resetState = () => {
        setFile(null);
        setSegments([]);
        setPdfUrl('');
        setCurrentSegmentIndex(-1);
        setIsPlaying(false);
        setHasStartedReading(false);
        setError(null);
        setCurrentWord(null);
        clearCache();

        // Stop Audio
        audioRef.current.pause();
        audioRef.current.currentTime = 0;
        if (requestFrameRef.current !== undefined) {
            cancelAnimationFrame(requestFrameRef.current);
        }
    };

    // ... (Toggle Play/Pause) ...
    // Update Toggle Play to start/stop tracking
    const togglePlay = () => {
        if (isPlaying) {
            // Just pause. The fetch, if pending, will complete and cache silently.
            audioRef.current.pause();
            if (requestFrameRef.current !== undefined) {
                cancelAnimationFrame(requestFrameRef.current);
            }
            setIsPlaying(false);
        } else {
            if (currentSegmentIndex === -1 && segments.length > 0) {
                playSegment(0);
            } else if (audioRef.current.src && audioRef.current.currentTime > 0 && !audioRef.current.ended) {
                audioRef.current.play();
                setIsPlaying(true);
                // Restart tracker
                const trackWord = () => {
                    if (!audioRef.current.paused) {
                        const currentTime = audioRef.current.currentTime;
                        const segmentAlignment = alignmentMap.get(currentSegmentIndex);
                        if (segmentAlignment) {
                            const match = segmentAlignment.find(w => currentTime >= w.start && currentTime <= w.end);
                            if (match) setCurrentWord(match);
                        }
                        requestFrameRef.current = requestAnimationFrame(trackWord);
                    }
                };
                trackWord();

            } else {
                playSegment(currentSegmentIndex);
            }
        }
    };


    // ... (Effects) ...

    return {
        apiKey, setApiKey,
        file, handleFileChange,
        handleConvert,
        resetState,
        segments, pdfUrl,
        currentSegmentIndex,
        isPlaying,
        hasStartedReading,
        isLoading,
        error, setError,
        playSegment, togglePlay, playSegmentWord,
        // Settings exports
        voice, setVoice,
        speed, setSpeed,
        modelStrategy, setModelStrategy,
        currentWord // Export this
    };

};

