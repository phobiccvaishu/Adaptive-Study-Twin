// Test Groq connectivity
import Groq from 'groq-sdk';
import dotenv from 'dotenv';
dotenv.config();

const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });

async function test() {
    console.log('[Test] GROQ_API_KEY:', process.env.GROQ_API_KEY?.substring(0, 15) + '...');
    try {
        const completion = await groq.chat.completions.create({
            model: 'llama-3.3-70b-versatile',
            messages: [
                { role: 'system', content: 'You are an academic tutor. Be concise.' },
                { role: 'user', content: 'Explain IoT architecture in exactly 2 sentences.' }
            ],
            max_tokens: 150,
            temperature: 0.7,
        });
        const text = completion.choices[0]?.message?.content;
        console.log('[✅ GROQ SUCCESS]:', text?.trim());
    } catch (err) {
        console.error('[❌ GROQ FAILED]:', err.status, err.message);
    }
}

test();