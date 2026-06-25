const OpenAI = require('openai');
require('dotenv').config();

const apiKey = process.env.OPENAI_API_KEY;
const openai = new OpenAI({
    apiKey: apiKey,
    baseURL: "https://generativelanguage.googleapis.com/v1beta/openai/"
});

async function test() {
    try {
        console.log("Testing Gemini with model: models/gemini-1.5-flash");
        const response = await openai.chat.completions.create({
            model: "models/gemini-1.5-flash",
            messages: [{ role: "user", content: "hi" }]
        });
        console.log("Response:", response.choices[0].message.content);
    } catch (err) {
        console.error("Error Status:", err.status);
        console.error("Error Message:", err.message);
        console.error("Error Body:", err.body);
    }
}

test();
