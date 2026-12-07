/**
 * mlClient.js
 * Gateway client connecting Express backend to the Python FastAPI ML microservice.
 * Uses native fetch (Node 18+) with timeout via AbortController.
 */

const ML_URL = process.env.ML_SERVICE_URL || 'http://127.0.0.1:8000';
const INTERNAL_TOKEN = process.env.ML_INTERNAL_TOKEN || null;

/**
 * Performs a POST request to the ML service with timeout.
 */
async function mlPost(path, body, { timeoutMs = 8000 } = {}) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    const headers = {
        'Content-Type': 'application/json',
    };
    if (INTERNAL_TOKEN) {
        headers['x-internal-token'] = INTERNAL_TOKEN;
    }

    try {
        const response = await fetch(`${ML_URL}${path}`, {
            method: 'POST',
            headers,
            body: JSON.stringify(body),
            signal: controller.signal,
        });

        if (!response.ok) {
            let errorDetail = `HTTP ${response.status}`;
            try {
                const errJson = await response.json();
                errorDetail = JSON.stringify(errJson);
            } catch (_) {}
            const err = new Error(`ML service error on ${path}: ${errorDetail}`);
            err.status = response.status;
            throw err;
        }

        return await response.json();
    } catch (err) {
        if (err.name === 'AbortError') {
            const timeoutErr = new Error(`ML service request timed out after ${timeoutMs}ms`);
            timeoutErr.status = 504;
            throw timeoutErr;
        }
        throw err;
    } finally {
        clearTimeout(timeoutId);
    }
}

/**
 * Performs a DELETE request to the ML service with timeout.
 */
async function mlDelete(path, { timeoutMs = 8000 } = {}) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    const headers = {};
    if (INTERNAL_TOKEN) {
        headers['x-internal-token'] = INTERNAL_TOKEN;
    }

    try {
        const response = await fetch(`${ML_URL}${path}`, {
            method: 'DELETE',
            headers,
            signal: controller.signal,
        });

        if (!response.ok) {
            let errorDetail = `HTTP ${response.status}`;
            try {
                const errJson = await response.json();
                errorDetail = JSON.stringify(errJson);
            } catch (_) {}
            const err = new Error(`ML service delete error on ${path}: ${errorDetail}`);
            err.status = response.status;
            throw err;
        }

        return await response.json();
    } catch (err) {
        if (err.name === 'AbortError') {
            const timeoutErr = new Error(`ML service delete request timed out after ${timeoutMs}ms`);
            timeoutErr.status = 504;
            throw timeoutErr;
        }
        throw err;
    } finally {
        clearTimeout(timeoutId);
    }
}

/**
 * Calls /v1/classify-diagram on the ML service.
 */
export async function classifyDiagram(text) {
    return await mlPost('/v1/classify-diagram', { text });
}

/**
 * Calls /ml/rag/ingest on the ML service (timeout: 60s).
 * Returns null on any failure without throwing.
 */
export async function ragIngest({ sessionId, filename, text }) {
    if (process.env.USE_ML_SERVICE !== 'true') return null;
    try {
        return await mlPost(
            '/ml/rag/ingest',
            { sessionId, filename, text },
            { timeoutMs: 60000 }
        );
    } catch (err) {
        console.warn(`[mlClient] ragIngest failed for session ${sessionId}:`, err.message);
        return null;
    }
}

/**
 * Calls /ml/rag/retrieve on the ML service (timeout: 8s).
 * Returns null on any failure without throwing.
 */
export async function ragRetrieve({ sessionId, query, topK = 4 }) {
    if (process.env.USE_ML_SERVICE !== 'true') return null;
    try {
        return await mlPost(
            '/ml/rag/retrieve',
            { sessionId, query, topK },
            { timeoutMs: 8000 }
        );
    } catch (err) {
        console.warn(`[mlClient] ragRetrieve failed for session ${sessionId}:`, err.message);
        return null;
    }
}

/**
 * Calls DELETE /ml/rag/{sessionId} on the ML service (timeout: 8s).
 * Returns null on any failure without throwing.
 */
export async function ragDelete(sessionId) {
    if (process.env.USE_ML_SERVICE !== 'true') return null;
    try {
        return await mlDelete(`/ml/rag/${sessionId}`, { timeoutMs: 8000 });
    } catch (err) {
        console.warn(`[mlClient] ragDelete failed for session ${sessionId}:`, err.message);
        return null;
    }
}

/**
 * Calls /ml/health on the ML service using native fetch.
 */
export async function mlHealth() {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 3000);

    try {
        const response = await fetch(`${ML_URL}/ml/health`, {
            method: 'GET',
            signal: controller.signal,
        });
        const data = await response.json();
        return {
            reachable: response.ok,
            status: response.status,
            data,
        };
    } catch (err) {
        return {
            reachable: false,
            error: err.message,
        };
    } finally {
        clearTimeout(timeoutId);
    }
}

/**
 * Performs a GET request to the ML service with timeout.
 */
async function mlGet(path, { timeoutMs = 8000 } = {}) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    const headers = {};
    if (INTERNAL_TOKEN) headers['x-internal-token'] = INTERNAL_TOKEN;
    try {
        const response = await fetch(`${ML_URL}${path}`, { method: 'GET', headers, signal: controller.signal });
        if (!response.ok) {
            const err = new Error(`ML service error on ${path}: HTTP ${response.status}`);
            err.status = response.status;
            throw err;
        }
        return await response.json();
    } finally {
        clearTimeout(timeoutId);
    }
}

// ---------------------------------------------------------------------------
// Local LLM (self-hosted model, no API key)
// ---------------------------------------------------------------------------

/**
 * Generates a chat completion with the self-hosted model in the ML service.
 * CPU generation is slow, so the timeout is long (LLM_TIMEOUT_MS, default 5 min).
 * Throws on failure so callers can surface an error.
 */
export async function llmChat({ messages, maxTokens = 512, temperature = 0.7 }) {
    const timeoutMs = parseInt(process.env.LLM_TIMEOUT_MS || '300000', 10);
    const res = await mlPost('/ml/llm/chat', { messages, maxTokens, temperature }, { timeoutMs });
    return res.content || '';
}

export async function llmStatus() {
    return await mlGet('/ml/llm/status', { timeoutMs: 3000 });
}

// ---------------------------------------------------------------------------
// Study-style learner (learns how each student studies best)
// Learner calls never throw: the tutor keeps working if the ML service is down.
// ---------------------------------------------------------------------------

export async function learnerRecommend({ userId, subject, message }) {
    if (process.env.USE_ML_SERVICE !== 'true') return null;
    try {
        return await mlPost('/ml/learner/recommend', { userId: String(userId), subject, message }, { timeoutMs: 3000 });
    } catch (err) {
        console.warn('[mlClient] learnerRecommend failed:', err.message);
        return null;
    }
}

export async function learnerFeedback({ userId, style, reward, signal = 'thumbs', subject }) {
    if (process.env.USE_ML_SERVICE !== 'true') return null;
    try {
        return await mlPost('/ml/learner/feedback', { userId: String(userId), style, reward, signal, subject }, { timeoutMs: 3000 });
    } catch (err) {
        console.warn('[mlClient] learnerFeedback failed:', err.message);
        return null;
    }
}

export async function learnerOnboarding({ userId, answers }) {
    if (process.env.USE_ML_SERVICE !== 'true') return null;
    try {
        return await mlPost('/ml/learner/onboarding', { userId: String(userId), answers }, { timeoutMs: 3000 });
    } catch (err) {
        console.warn('[mlClient] learnerOnboarding failed:', err.message);
        return null;
    }
}

export async function learnerProfile(userId) {
    if (process.env.USE_ML_SERVICE !== 'true') return null;
    try {
        return await mlGet(`/ml/learner/profile/${encodeURIComponent(String(userId))}`, { timeoutMs: 3000 });
    } catch (err) {
        console.warn('[mlClient] learnerProfile failed:', err.message);
        return null;
    }
}

export async function learnerQuestions() {
    return await mlGet('/ml/learner/onboarding/questions', { timeoutMs: 3000 });
}
