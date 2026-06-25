const { GoogleGenerativeAI } = require("@google/generative-ai");
require('dotenv').config();

const apiKey = process.env.OPENAI_API_KEY;
const genAI = new GoogleGenerativeAI(apiKey);

async function test() {
    try {
        console.log("Testing Native Gemini SDK with model: gemini-flash-latest");
        const model = genAI.getGenerativeModel({ model: "gemini-flash-latest" });
        const result = await model.generateContent("hi");
        console.log("Response:", result.response.text());
    } catch (err) {
        console.error("Error Message:", err.message);
    }
}

test();
