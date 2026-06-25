const { GoogleGenerativeAI } = require("@google/generative-ai");
require('dotenv').config();

const apiKey = process.env.OPENAI_API_KEY;
const genAI = new GoogleGenerativeAI(apiKey);

async function test() {
    try {
        console.log("Listing available models...");
        // Native SDK doesn't have a direct listModels, we have to use fetch
        const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`);
        const data = await response.json();
        console.log("Models:", data.models.map(m => m.name));
    } catch (err) {
        console.error("Error:", err.message);
    }
}

test();
