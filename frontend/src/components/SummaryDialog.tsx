import React, { useState } from 'react';
import { Dialog, Button, Flex, Text, Box } from '@radix-ui/themes';
import { BookOpen, Copy, Check, Sparkles } from 'lucide-react';
import axios from 'axios';
import ReactMarkdown from 'react-markdown';

interface SummaryDialogProps {
    file: File | null;
    pdfUrl?: string;
    apiKey: string;
}

export const SummaryDialog: React.FC<SummaryDialogProps> = ({ file, pdfUrl, apiKey }) => {
    const [open, setOpen] = useState(false);
    const [summary, setSummary] = useState<string | null>(null);
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [isCopied, setIsCopied] = useState(false);

    const handleSummarize = async () => {
        if (!apiKey) return;

        // Prefer server filename from pdfUrl if available
        let filename = file?.name;
        if (pdfUrl) {
            const parts = pdfUrl.split('/');
            const lastPart = parts.pop();
            if (lastPart) filename = decodeURIComponent(lastPart);
        }

        if (!filename) return;

        setIsLoading(true);
        setError(null);

        try {
            const res = await axios.post('/summarize', {
                filename: filename
            }, {
                headers: { 'X-OpenAI-Key': apiKey }
            });

            if (res.data.summary) {
                setSummary(res.data.summary);
            } else {
                setError("No summary returned.");
            }

        } catch (err: any) {
            console.error(err);
            setError(err.response?.data?.error || "Failed to generate summary.");
        } finally {
            setIsLoading(false);
        }
    };

    const copyToClipboard = () => {
        if (summary) {
            navigator.clipboard.writeText(summary);
            setIsCopied(true);
            setTimeout(() => setIsCopied(false), 2000);
        }
    };

    return (
        <Dialog.Root open={open} onOpenChange={setOpen}>
            <Dialog.Trigger>
                <Button variant="soft" color="indigo" disabled={!file || !apiKey} style={{ marginLeft: 'auto' }}>
                    <Sparkles size={16} />
                    Summarize
                </Button>
            </Dialog.Trigger>

            <Dialog.Content style={{ maxWidth: 600, maxHeight: '85vh', display: 'flex', flexDirection: 'column' }}>
                <Dialog.Title>Document Summary</Dialog.Title>
                <Dialog.Description size="2" mb="4">
                    Generate a comprehensive study guide and summary using AI.
                </Dialog.Description>

                {error && (
                    <Box mb="3" p="2" style={{ backgroundColor: 'var(--red-3)', color: 'var(--red-11)', borderRadius: 4 }}>
                        <Text size="2">{error}</Text>
                    </Box>
                )}

                <Box style={{ flex: 1, overflowY: 'auto', minHeight: 300, backgroundColor: 'var(--gray-2)', padding: 16, borderRadius: 8, border: '1px solid var(--gray-5)' }}>
                    {isLoading ? (
                        <Flex direction="column" gap="2" align="center" justify="center" style={{ height: '100%' }}>
                            <Sparkles className="animate-spin-slow" size={32} color="var(--indigo-9)" />
                            <Text color="gray">Generating summary with AI...</Text>
                        </Flex>
                    ) : summary ? (
                        <div className="markdown-body">
                            <ReactMarkdown>{summary}</ReactMarkdown>
                        </div>
                    ) : (
                        <Flex align="center" justify="center" style={{ height: '100%' }}>
                            <Button onClick={handleSummarize} size="3" variant="surface">
                                Generate Summary
                            </Button>
                        </Flex>
                    )}
                </Box>

                <Flex gap="3" mt="4" justify="end">
                    {summary && (
                        <Button variant="outline" onClick={copyToClipboard}>
                            {isCopied ? <Check size={16} /> : <Copy size={16} />}
                            {isCopied ? "Copied" : "Copy Markdown"}
                        </Button>
                    )}
                    <Dialog.Close>
                        <Button variant="soft" color="gray">Close</Button>
                    </Dialog.Close>
                </Flex>
            </Dialog.Content>
        </Dialog.Root>
    );
};
