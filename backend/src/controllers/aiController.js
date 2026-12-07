import { createRequire } from "module";
const require = createRequire(import.meta.url);
const AdmZip = require("adm-zip");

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
import QueryLog from "../models/QueryLog.js";
import { classifyTopic, classifyTopicML } from "../utils/DiagramClassifier.js";
import { ragIngest, ragRetrieve, ragDelete, llmChat, learnerRecommend, learnerFeedback, learnerProfile, learnerOnboarding, learnerQuestions } from "../services/mlClient.js";

// LLM_PROVIDER=local (default): the self-hosted model in ml_service — no API key, no limits.
// LLM_PROVIDER=groq: optional hosted fallback (needs GROQ_API_KEY).
const LLM_PROVIDER = (process.env.LLM_PROVIDER || "local").toLowerCase();
const GROQ_MODEL = "llama-3.3-70b-versatile";
let groqClient = null;
async function getGroq() {
    if (!groqClient) {
        const { default: Groq } = await import("groq-sdk");
        groqClient = new Groq({ apiKey: process.env.GROQ_API_KEY });
    }
    return groqClient;
}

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
    if (LLM_PROVIDER === "groq") {
        const groq = await getGroq();
        const completion = await groq.chat.completions.create({ model: GROQ_MODEL, messages: messages, max_tokens: maxTokens, temperature: 0.7 });
        return completion.choices[0] && completion.choices[0].message ? completion.choices[0].message.content : "";
    }
    return await llmChat({ messages: messages, maxTokens: maxTokens, temperature: 0.7 });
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
        var documentSessionId = body.documentSessionId;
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
        var subject = body.subject ? String(body.subject).substring(0, 200) : undefined;

        // Ask the study-style model how THIS student learns best right now.
        var rec = await learnerRecommend({ userId: user._id, subject: subject, message: message });
        var teachingStyle = rec ? rec.style : learningStyle;
        var styleInstructions = rec ? rec.instructions : ("Teaching style: " + learningStyle + ".");

        var ragGrounded = false;
        var ragSources = [];
        var sourceMaterialText = "";

        if (documentSessionId && user) {
            try {
                const sessionDoc = await StudySession.findOne({ sessionId: documentSessionId, user: user._id });
                if (sessionDoc) {
                    const ragRes = await ragRetrieve({
                        sessionId: documentSessionId,
                        query: message,
                        topK: 4,
                    });
                    const chunks = (ragRes && Array.isArray(ragRes.chunks)) ? ragRes.chunks : [];
                    if (chunks.length > 0) {
                        ragGrounded = true;
                        ragSources = chunks.map((c) => ({
                            id: c.id,
                            position: c.position,
                            score: c.score,
                        }));

                        const formattedChunks = chunks
                            .map((c, idx) => `[${idx + 1}] ${String(c.text || "").substring(0, 1200)}`)
                            .join("\n");
                        sourceMaterialText =
                            "\n\nSOURCE MATERIAL (ground your answer in this; if it does not cover the question, say so and answer from general knowledge):\n" +
                            formattedChunks;
                    }
                }
            } catch (rErr) {
                console.warn("[RAG Retrieve Warning]:", rErr.message);
            }
        }

        var system =
            "You are an expert academic tutor for students preparing for exams.\n" +
            styleInstructions + "\n" +
            (weakAreas.length ? "The student has struggled with: " + weakAreas.join(", ") + ". Connect to these when relevant.\n" : "") +
            (rec && rec.confused ? "The student did not understand the previous explanation. Explain it differently and more simply.\n" : "") +
            "\nSTRICT RULES:\n" +
            "1. Write a thorough explanation (150-300 words).\n" +
            "2. Use markdown formatting: ## headers, **bold** key terms, bullet points.\n" +
            "3. Always include a real-world example or analogy.\n" +
            "4. End with exactly: **Next Step:** [one follow-up topic suggestion]\n" +
            "5. NEVER output JSON, Mermaid code, or diagram syntax." +
            sourceMaterialText;

        console.log("[Teaching Pipeline] style=" + teachingStyle + (rec ? " (" + rec.reason + ")" : "") + " | " + message.substring(0, 60));
        var text = await withRetry(function() { return callAI(system, message, isolatedHistory, 1500); });

        setImmediate(function() {
            ChatMessage.create({ user: user._id, sessionId: sessionId, role: "user", content: message }).catch(function(e) { console.error("[Persist user]:", e.message); });
            ChatMessage.create({ user: user._id, sessionId: sessionId, role: "assistant", content: text, style: teachingStyle, subject: subject }).catch(function(e) { console.error("[Persist assistant]:", e.message); });
        });

        const responsePayload = { message: text, style: teachingStyle, styleLabel: rec ? rec.label : teachingStyle, styleReason: rec ? rec.reason : "profile" };
        if (ragGrounded) {
            responsePayload.sources = ragSources;
        }
        res.json(responsePayload);
    } catch (err) {
        console.error("[Teaching Pipeline CRASH]:", err.status, err.message);
        var status = (err.status && err.status >= 500 && err.status < 600) ? err.status : 500;
        res.status(status).json({ message: "The AI tutor encountered an error. Please try again." });
    }
};

export const getVisualization = async function(req, res) {
    var topic = req.body && req.body.topic;
    if (!topic || !topic.trim()) return res.json(null);
    try {
        var classification = await classifyTopicML(topic);

        // Step 7: Fire-and-forget query logging for future classifier relabeling
        if (req.user) {
            setImmediate(function() {
                QueryLog.create({
                    user: req.user._id,
                    text: String(topic).substring(0, 500),
                    predictedRoute: classification.type,
                    confidence: classification.confidence,
                    source: classification.source,
                }).catch(function(err) {
                    console.warn("[QueryLog] Failed to log query:", err.message);
                });
            });
        }

        if (classification.type === "none") {
            return res.json(null);
        }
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
        var subject = req.body.subject || "";
        var topic = req.body.topic || "";
        var documentSessionId = req.body.documentSessionId;

        var sourceMaterialText = "";
        if (documentSessionId) {
            try {
                const query = `${subject} ${topic}`.trim() || "quiz topic";
                const ragRes = await ragRetrieve({
                    sessionId: documentSessionId,
                    query: query,
                    topK: 6,
                });
                const chunks = (ragRes && Array.isArray(ragRes.chunks)) ? ragRes.chunks : [];
                if (chunks.length > 0) {
                    const formatted = chunks.map((c, idx) => `[${idx + 1}] ${String(c.text || "").substring(0, 1200)}`).join("\n");
                    sourceMaterialText = "\n\nSOURCE MATERIAL (all questions must be answerable from this source material):\n" + formatted;
                }
            } catch (rErr) {
                console.warn("[RAG Quiz Warning]:", rErr.message);
            }
        }

        var quizSystem = "You are a quiz generator for academic students.\n" +
            "Output ONLY a valid JSON array of 10 questions, no markdown:\n" +
            '[{ "question": "...", "options": ["A", "B", "C", "D"], "correctAnswer": "A", "explanation": "..." }]' +
            sourceMaterialText;
        var raw = "";
        try {
            raw = await withRetry(function() { return callAI(quizSystem, 'Generate quiz: Subject="' + subject + '", Topic="' + topic + '"', [], 1500); });
        } catch (llmErr) {
            console.warn("[Groq LLM Fallback] External LLM failed or unconfigured for quiz:", llmErr.message);
            return res.json([
                {
                    question: `What is the core concept of ${topic || subject}?`,
                    options: ["Key academic principle", "Irrelevant point", "Secondary detail", "None of the above"],
                    correctAnswer: "Key academic principle",
                    explanation: `Understanding ${topic || subject} is fundamental.`
                }
            ]);
        }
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
        var session = new StudySession({ sessionId: sessionId, user: req.user ? req.user._id : undefined, filename: originalname, mimetype: mimetype, extractedText: result.text });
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

        var isIndexed = false;
        var chunkCount = 0;
        var isGrounded = false;

        if (result.text && result.text.trim()) {
            try {
                const ingestRes = await ragIngest({
                    sessionId: sessionId,
                    filename: originalname,
                    text: result.text,
                });
                if (ingestRes && ingestRes.chunkCount > 0) {
                    isIndexed = true;
                    isGrounded = true;
                    chunkCount = ingestRes.chunkCount;
                }
            } catch (ragErr) {
                console.warn(`[RAG Ingestion Warning] Failed to index document for session ${sessionId}:`, ragErr.message);
            }
        }

        res.status(200).json({
            sessionId: sessionId,
            text: result.text,
            filename: originalname,
            fileType: result.type,
            indexed: isIndexed,
            chunks: chunkCount,
            grounded: isGrounded,
        });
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

        // TODO: In future phases, utilize semantic RAG retrieval / centroid selection for note generation.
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

// ---------------------------------------------------------------------------
// Study-style learning loop
// ---------------------------------------------------------------------------

const VALID_STYLES = ["visual", "textual", "practical", "analogy", "socratic", "stepwise"];

/** POST /api/ai/feedback  { style, helpful: boolean, subject? } — thumbs up/down on an answer. */
export const answerFeedback = async function(req, res) {
    var style = req.body && req.body.style;
    if (!VALID_STYLES.includes(style)) return res.status(400).json({ message: "Unknown style" });
    var helpful = !!req.body.helpful;
    var profile = await learnerFeedback({
        userId: req.user._id,
        style: style,
        reward: helpful ? 1 : 0,
        signal: "thumbs",
        subject: req.body.subject,
    });
    if (profile) syncPrimaryStyle(req.user._id, profile);
    res.json({ ok: true, profile: profile });
};

/** GET /api/ai/learning-profile — what the model has learned about this student. */
export const getLearningProfile = async function(req, res) {
    var profile = await learnerProfile(req.user._id);
    if (!profile) return res.status(503).json({ message: "Learning model unavailable" });
    res.json(profile);
};

/** GET /api/ai/onboarding — questionnaire used to warm-start the model. */
export const getOnboardingQuestions = async function(req, res) {
    try {
        res.json(await learnerQuestions());
    } catch (err) {
        res.status(503).json({ message: "Learning model unavailable" });
    }
};

/** POST /api/ai/onboarding  { answers: ["visual", "practical", ...] } */
export const submitOnboarding = async function(req, res) {
    var answers = Array.isArray(req.body && req.body.answers) ? req.body.answers.filter(function(a) { return VALID_STYLES.includes(a); }) : [];
    var profile = await learnerOnboarding({ userId: req.user._id, answers: answers });
    if (!profile) return res.status(503).json({ message: "Learning model unavailable" });
    syncPrimaryStyle(req.user._id, profile);
    res.json(profile);
};

/** Keep StudyProfile.learningStyle in step with the learned model (used by the rest of the app). */
function syncPrimaryStyle(userId, profile) {
    if (!profile || !profile.primaryStyle) return;
    StudyProfile.updateOne({ user: userId }, { $set: { learningStyle: profile.primaryStyle } }, { upsert: true })
        .catch(function(e) { console.warn("[Learner sync]:", e.message); });
}

/**
 * Called after a quiz: the accuracy is the strongest signal of whether the style
 * the student was last taught in actually worked. Credits the most recent styled
 * answer from the last 48h on the same subject (or any subject as a fallback).
 */
export async function rewardStyleFromQuiz(userId, subject, accuracyPct) {
    try {
        var since = new Date(Date.now() - 48 * 3600 * 1000);
        var query = { user: userId, role: "assistant", style: { $in: VALID_STYLES }, createdAt: { $gte: since } };
        var last = null;
        if (subject) last = await ChatMessage.findOne(Object.assign({}, query, { subject: subject })).sort({ createdAt: -1 }).lean();
        if (!last) last = await ChatMessage.findOne(query).sort({ createdAt: -1 }).lean();
        if (!last) return null;
        var profile = await learnerFeedback({
            userId: userId,
            style: last.style,
            reward: Math.max(0, Math.min(1, accuracyPct / 100)),
            signal: "quiz",
            subject: subject || last.subject,
        });
        syncPrimaryStyle(userId, profile);
        return profile;
    } catch (err) {
        console.warn("[Learner quiz reward]:", err.message);
        return null;
    }
}

/** DELETE /api/ai/session/:sessionId — remove an uploaded document, its images and its RAG index. */
export const deleteSession = async function(req, res, next) {
    try {
        var sessionId = req.params.sessionId;
        var session = await StudySession.findOne({ sessionId: sessionId, user: req.user._id });
        if (!session) return res.status(404).json({ message: "Session not found" });
        await StudySession.deleteOne({ _id: session._id });
        await FileImage.deleteMany({ sessionId: sessionId });
        ragDelete(sessionId).catch(function() {});
        res.json({ message: "Session deleted" });
    } catch (err) { next(err); }
};
