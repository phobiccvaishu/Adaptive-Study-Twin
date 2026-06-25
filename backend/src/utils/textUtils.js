export const chunkText = (text, size) => {
    const chunks = [];
    if (!text) return chunks;
    const sentences = text.split(/[.!?]\s+/);
    let currentChunk = "";

    for (const sentence of sentences) {
        if ((currentChunk + sentence).length < size) {
            currentChunk += sentence + ". ";
        } else {
            if (currentChunk) chunks.push(currentChunk.trim());
            currentChunk = sentence + ". ";
        }
    }
    if (currentChunk) chunks.push(currentChunk.trim());
    return chunks;
};
