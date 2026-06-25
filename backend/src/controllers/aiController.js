import { createRequire } from "module";
const require = createRequire(import.meta.url);
const AdmZip = require("adm-zip");

import Groq from "groq-sdk";
import { parseFile } from "../utils/fileParser.js";
import StudySession from "../models/StudySession.js";
import FileImage from "../models/FileImage.js";
import { chunkText } from "../utils/textUtils.js";
import { generateNotesPDF } from "../utils/pdfService.js";
import crypto from "crypto";
import ChatMessage from "../models/ChatMessage.js";
import ChatSession from "../models/ChatSession.js";
import StudyAnalytics from "../models/StudyAnalytics.js";
import User from "../models/User.js";
import StudyProfile from "../models/StudyProfile.js";
import { classifyTopic } from "../utils/DiagramClassifier.js";

const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });
const AI_MODEL = "llama-3.3-70b-versatile";

async function callAI(system, prompt, history, maxTokens) {
    history = history || [];
    maxTokens = maxTokens || 1024;
    const messages = [
        { role: "system", content: system },
        ...history.map(function(m) {
            return { role: m.role === "assistant" ? "assistant" : "user", content: String(m.content || "").substring(0, 800) };
        }),
        { role: "user", content: String(prompt) }
    ];
    const completion = await groq.chat.completions.create({ model: AI_MODEL, messages: messages, max_tokens: maxTokens, temperature: 0.7 });
    return completion.choices[0] && completion.choices[0].message ? completion.choices[0].message.content : "";
}

async function withRetry(fn, maxRetries) {
    maxRetries = maxRetries || 3;
    var lastErr;
    for (var i = 0; i < maxRetries; i++) {
        try {
            return await fn();
        } catch (err) {
            lastErr = err;
            var isRetryable = err.status === 429 || err.status >= 500;
            console.error("[AI Retry " + (i + 1) + "/" + maxRetries + "] " + (err.status || "ERR") + ": " + String(err.message || "").substring(0, 100));
            if (isRetryable && i < maxRetries - 1) {
                await new Promise(function(r) { return setTimeout(r, Math.pow(2, i) * 1500); });
            } else {
                throw err;
            }
        }
    }
    throw lastErr;
}

function extractJSON(text) {
    var clean = text.replace(/```json\s*/gi, "").replace(/```\s*/gi, "").trim();
    var start = clean.search(/[{\[]/);
    if (start === -1) throw new Error("No JSON found in AI response");
    return JSON.parse(clean.slice(start));
}

export const chatTutor = async function(req, res) {
    try {
        var body = req.body;
        var message = body.message;
        var history = body.history;
        var sessionId = body.sessionId;
        var user = req.user;
        if (!user) return res.status(401).json({ message: "Not authorized" });
        if (!message || !message.trim()) return res.status(400).json({ message: "Empty message" });

        var isolatedHistory = (history || [])
            .filter(function(m) { return m.role === "user" || m.role === "assistant"; })
            .map(function(m) { return { role: m.role, content: String(m.content || "").substring(0, 800) }; })
            .slice(-6);

        var profile = await StudyProfile.findOne({ user: user._id }).lean();
        var weakAreas = (profile && profile.weakTopics) ? profile.weakTopics.map(function(t) { return t.topic; }).filter(Boolean).slice(0, 3) : [];
        var learningStyle = (profile && profile.learningStyle) ? profile.learningStyle : "textual";

        var system = "You are an expert academic tutor for students preparing for exams.\n" +
            "Teaching style: " + learningStyle + ".\n\n" +
            "STRICT RULES:\n" +
            "1. Write a thorough explanation (200-350 words).\n" +
            "2. Use markdown formatting: ## headers, **bold** key terms, bullet points.\n" +
            "3. Always include a real-world example or analogy.\n" +
            "4. End with exactly: **Next Step:** [one follow-up topic suggestion]\n" +
            "5. NEVER output JSON, Mermaid code, or diagram syntax.";

        console.log("[Teaching Pipeline] " + message.substring(0, 60));
        var text = await withRetry(function() { return callAI(system, message, isolatedHistory, 1500); });

        setImmediate(function() {
            ChatMessage.create({ user: user._id, sessionId: sessionId, role: "user", content: message }).catch(function(e) { console.error("[Persist user]:", e.message); });
            ChatMessage.create({ user: user._id, sessionId: sessionId, role: "assistant", content: text }).catch(function(e) { console.error("[Persist assistant]:", e.message); });
        });

        res.json({ message: text });
    } catch (err) {
        console.error("[Teaching Pipeline CRASH]:", err.status, err.message);
        res.status(500).json({ message: "The AI tutor encountered an error. Please try again." });
    }
};

export const getVisualization = async function(req, res) {
    var topic = req.body && req.body.topic;
    if (!topic || !topic.trim()) return res.json(null);
    try {
        var classification = classifyTopic(topic);
        console.log("[Visual Pipeline] " + classification.type + " | " + topic.substring(0, 60));
        var visualData = null;

        if (classification.type === "biological") {
            var bioSystem = "You are a biology diagram specialist.\n" +
                "Generate ONLY valid JSON, no explanation, no markdown:\n" +
                '{ "title": "Structure Name", "structures": [{ "id": "s1", "label": "Component", "description": "Function.", "shape": "ellipse", "x": 400, "y": 250, "width": 140, "height": 80, "color": "#4ade80" }], "connections": [] }\n' +
                "Rules: 6-10 structures, spread across 800x500 viewbox, distinct colors.";
            var bioRaw = await withRetry(function() { return callAI(bioSystem, "Biological structure diagram: " + topic, [], 900); });
            visualData = { type: "biological", data: extractJSON(bioRaw) };
        } else {
            var hints = { layered: "graph TD with subgraph for each layer", architecture: "graph LR with component nodes", flowchart: "flowchart TD with decision diamonds", tree: "graph TD with parent-child hierarchy", cyclic: "graph TD with cycle back-arrows", timeline: "graph LR for sequential steps", uml: "classDiagram", grid: "graph TD" };
            var hint = hints[classification.type] || "graph TD";
            var mermaidSystem = "You are a technical diagram specialist.\n" +
                "Generate ONLY valid JSON, no explanation, no markdown:\n" +
                '{ "code": "graph TD\\n  A[Node] --> B[Node]" }\n' +
                "Rules: Use " + hint + " format. 8-15 meaningful topic-specific nodes. Real technical labels. Valid Mermaid 11 syntax.\n" +
                "CRITICAL: NEVER put square brackets [ ] inside a node label — they break parsing. Use parentheses () instead.\n" +
                "CRITICAL: NEVER put angle brackets < > inside a node label. Use plain text.\n" +
                "CRITICAL: Each node label must be short, plain text only, no code syntax or array notation.";
            var mermaidRaw = await withRetry(function() { return callAI(mermaidSystem, classification.type + " diagram: " + topic, [], 900); });
            visualData = { type: classification.type, data: extractJSON(mermaidRaw) };
        }

        if (req.user) {
            setImmediate(function() {
                StudyProfile.updateOne({ user: req.user._id }, { $inc: { "engagementStats.totalVisualsViewed": 1 } }).catch(function() {});
            });
        }
        res.json(visualData);
    } catch (err) {
        console.error("[Visual Pipeline Error]:", err.message);
        res.status(200).json(null);
    }
};

export const generateQuiz = async function(req, res, next) {
    try {
        var subject = req.body.subject;
        var topic = req.body.topic;
        var quizSystem = "You are a quiz generator for academic students.\n" +
            "Output ONLY a valid JSON array of 10 questions, no markdown:\n" +
            '[{ "question": "...", "options": ["A", "B", "C", "D"], "correctAnswer": "A", "explanation": "..." }]';
        var raw = await withRetry(function() { return callAI(quizSystem, 'Generate quiz: Subject="' + subject + '", Topic="' + topic + '"', [], 1500); });
        var questions = extractJSON(raw);
        res.json(Array.isArray(questions) ? questions : (questions.questions || []));
    } catch (err) {
        next(err);
    }
};

export const uploadFile = async function(req, res, next) {
    try {
        if (!req.file) return res.status(400).json({ error: "No file uploaded" });
        var mimetype = req.file.mimetype;
        var buffer = req.file.buffer;
        var originalname = req.file.originalname;
        var result = await parseFile(mimetype, buffer);
        var sessionId = crypto.randomUUID();
        var session = new StudySession({ sessionId: sessionId, filename: originalname, mimetype: mimetype, extractedText: result.text });
        await session.save();
        if (mimetype.includes("officedocument")) {
            try {
                var zip = new AdmZip(buffer);
                var entries = zip.getEntries().filter(function(e) { return e.entryName.includes("media/") && /\.(png|jpg|jpeg)$/i.test(e.entryName); });
                for (var entry of entries) {
                    var ext = entry.entryName.split(".").pop();
                    await FileImage.create({ sessionId: sessionId, filename: entry.name, mimetype: "image/" + ext, data: "data:image/" + ext + ";base64," + entry.getData().toString("base64"), caption: "Extracted from " + originalname });
                }
            } catch (e) { console.warn("[File] Office extraction failed:", e.message); }
        }
        res.status(200).json({ sessionId: sessionId, text: result.text, filename: originalname, fileType: result.type });
    } catch (err) { next(err); }
};

export const generateNotes = async function(req, res, next) {
    try {
        var sessionId = req.body.sessionId;
        var manualText = req.body.extractedText;
        var text = manualText;
        if (sessionId) {
            var sess = await StudySession.findOne({ sessionId: sessionId });
            if (sess) text = sess.extractedText;
        }
        if (!text) return res.status(400).json({ error: "No text provided" });
        var chunks = chunkText(text, 3500);
        var notes = [];
        for (var chunk of chunks) {
            var notesSystem = 'Create structured academic notes. Return JSON only:\n{ "notes": "markdown", "simplified": "simple version", "keyPoints": ["..."], "summary": "..." }';
            var raw = await withRetry(function() { return callAI(notesSystem, "Process: " + chunk, [], 1500); });
            try { notes.push(extractJSON(raw)); } catch (e) { notes.push({ notes: raw }); }
        }
        res.json({ notes: notes });
    } catch (err) { next(err); }
};

export const getNextStep = async function(req, res) {
    try {
        var session = await StudySession.findOne({ sessionId: req.query.sessionId });
        res.json((session && session.nextStep) ? session.nextStep : { action: "start" });
    } catch (err) { res.status(500).json({ error: err.message }); }
};

export const evaluateAnswers = async function(req, res, next) {
    try {
        var sessionId = req.body.sessionId;
        var answers = req.body.answers;
        var session = await StudySession.findOne({ sessionId: sessionId });
        if (!session) return res.status(404).json({ error: "Session not found" });
        var score = 0;
        var results = (session.quizQuestions || []).map(function(q, i) {
            var userAns = answers.find(function(a) { return a.index === i; }) || {};
            var isCorrect = userAns.selected === q.correctAnswer;
            if (isCorrect) score++;
            return { question: q.question, isCorrect: isCorrect, correctAnswer: q.correctAnswer, explanation: q.explanation };
        });
        res.json({ score: score, results: results });
    } catch (err) { next(err); }
};

export const exportPDF = async function(req, res, next) {
    try {
        var session = await StudySession.findOne({ sessionId: req.body.sessionId });
        res.setHeader("Content-Type", "application/pdf");
        generateNotesPDF({ title: (session && session.filename) ? session.filename : "Study Notes", notes: session && session.notes }, res);
    } catch (err) { next(err); }
};