import React, { useEffect, useRef } from 'react';
import { Box, Card, Text, Skeleton, Flex } from '@radix-ui/themes';

import type { WordAlignment, Segment } from '../types';

interface ReaderProps {
    pdfUrl: string;
    segments: Segment[];
    currentSegmentIndex: number;
    onSegmentClick: (index: number) => void;
    currentWord: WordAlignment | null;
}

export const Reader: React.FC<ReaderProps> = ({
    pdfUrl,
    segments,
    currentSegmentIndex,
    onSegmentClick,
    currentWord
}) => {
    const activeRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (activeRef.current) {
            activeRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
    }, [currentSegmentIndex]);

    // Helper to render text with word highlight
    const renderSegmentText = (text: string, isActive: boolean) => {
        if (!isActive || !currentWord) return text;

        // Note: Simple string matching is brittle if multiple same words exist.
        // Ideally we use offsets. Backend "alignment" might have character start/end too if using whisper verbose?
        // Whisper Alignment: start/end times + word text. No char offset.
        // We can highlight ALL occurrences of the word in the segment? Or try to be smarter?
        // Since we don't have exact char offsets from backend for the TEXT string (only audio time), 
        // we will highlight based on the currentWord.word content.
        // Better yet, if we can match the sequence.

        // For now, let's just highlight the word if it matches currentWord.word
        // To avoid highlighting "act" in "action", we match word boundaries or split by space.

        const words = text.split(' ');
        return words.map((w, i) => {
            // Very basic matching: normalized basic cleanup
            const cleanW = w.replace(/[.,/#!$%^&*;:{}=\-_`~()]/g, "").toLowerCase();
            const cleanTarget = currentWord.word.trim().replace(/[.,/#!$%^&*;:{}=\-_`~()]/g, "").toLowerCase();

            // This is imprecise but good visual feedback for now.
            // A more robust way requires char-level alignment from backend.
            const isMatch = cleanW === cleanTarget;

            return (
                <span
                    key={i}
                    style={{
                        backgroundColor: isMatch ? '#00ff0050' : 'transparent',
                        borderRadius: '2px',
                        transition: 'background-color 0.1s'
                    }}
                >
                    {w}{' '}
                </span>
            );
        });
    };

    return (
        <Box p="4" style={{ height: '100%', overflowY: 'auto' }}>
            {segments.length > 0 ? (
                segments.map((seg, index) => {
                    const isActive = index === currentSegmentIndex;
                    return (
                        <Box
                            key={index}
                            ref={isActive ? activeRef : null}
                            onClick={() => onSegmentClick(index)}
                            mb="3"
                            style={{ cursor: 'pointer' }}
                        >
                            <Card variant={isActive ? "classic" : "ghost"} style={{ transition: 'all 0.2s', backgroundColor: isActive ? 'var(--accent-a3)' : 'transparent' }}>
                                <Text
                                    size="3"
                                    style={{
                                        lineHeight: '1.6',
                                        color: isActive ? 'var(--accent-11)' : 'var(--gray-11)',
                                        fontWeight: isActive ? 500 : 400
                                    }}
                                >
                                    {renderSegmentText(seg.text, isActive)}
                                </Text>
                            </Card>
                        </Box>
                    );
                })
            ) : pdfUrl ? (
                <Box style={{ padding: '1rem' }}>
                    <Flex direction="column" gap="4">
                        <Skeleton loading={true}>
                            <Text size="3" style={{ lineHeight: '1.6' }}>
                                Lorem ipsum dolor sit amet, consectetur adipiscing elit. Pellentesque felis tellus,
                                efficitur id convallis a, viverra eget libero. Nam magna erat, fringilla sed commodo sed,
                                aliquet nec magna.
                            </Text>
                        </Skeleton>
                        <Skeleton loading={true}>
                            <Text size="3" style={{ lineHeight: '1.6' }}>
                                Suspendisse potenti. Cras mollis, ipsum et maximus efficitur, ex augue rhoncus elit,
                                eget sagittis nulla augue eu mauris.
                            </Text>
                        </Skeleton>
                        <Skeleton loading={true}>
                            <Text size="3" style={{ lineHeight: '1.6' }}>
                                Short segment loading placeholder.
                            </Text>
                        </Skeleton>
                        <Skeleton loading={true} style={{ width: '60%' }}>
                            <Text size="3" style={{ lineHeight: '1.6' }}>
                                Another partial line.
                            </Text>
                        </Skeleton>
                    </Flex>
                    <Text size="2" color="gray" mt="5" align="center">Analyzing document structure...</Text>
                </Box>
            ) : (
                <Box p="5">
                    <Text color="gray" size="2" align="center">Upload a PDF to see text segments here.</Text>
                </Box>
            )}
            {/* Spacer for player */}
            <Box height="100px" />
        </Box>
    );
};
