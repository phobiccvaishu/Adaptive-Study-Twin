/**
 * DEPRECATED: All image generation is now handled by the backend 
 * to ensure CORS compliance and bypass Brave Shields.
 */
export const generateImageFromPrompt = async (rawPrompt) => {
    console.warn('[ImageService] Frontend generation is deprecated. Use backend API.');
    return null;
};