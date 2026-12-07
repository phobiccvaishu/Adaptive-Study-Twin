/**
 * DiagramClassifier.js
 * Intent classifier for educational diagram routing.
 * Provides legacy regex-based classifyTopic and ML microservice-backed classifyTopicML.
 */

import { classifyDiagram } from '../services/mlClient.js';

const BIOLOGY_TERMS = /chloroplast|mitochondria|cell|organelle|nucleus|dna|rna|protein|virus|bacteria|anatomy|heart|brain|lung|neuron|ribosome|photosynthesis|membrane|chromosome|enzyme|hormone|tissue|plant cell|animal cell|prokaryote|eukaryote/i;

const TREE_TERMS = /binary search tree|bst|avl tree|red.?black tree|b\+?tree|heap|trie|decision tree|parse tree|syntax tree|expression tree|segment tree|binary tree|tree traversal|inorder|preorder|postorder/i;

const GRID_TERMS = /wumpus world|matrix|grid|chessboard|game board|sudoku|lattice|adjacency matrix/i;

const LAYERED_TERMS = /osi model|tcp.?ip|iot architecture|7.layer|seven.layer|protocol stack|network layer|internet layer|transport layer|application layer|presentation layer|session layer|data link|physical layer/i;

const CYCLIC_TERMS = /krebs cycle|calvin cycle|cell cycle|nitrogen cycle|water cycle|carbon cycle|mitosis|meiosis|circular|life cycle|feedback loop|recursion diagram/i;

const FLOWCHART_TERMS = /flowchart|workflow|compiler|algorithm|expert system|decision flow|process flow|sdlc|agile|waterfall|pipeline steps|step.?by.?step|how does .+ work/i;

const ARCHITECTURE_TERMS = /system design|microservices|cloud architecture|distributed system|rest api|client.?server|load balancer|message queue|kafka|kubernetes|docker|database design|er diagram|entity relationship|class diagram|uml/i;

const TIMELINE_TERMS = /timeline|history of|evolution of|chronology|sequence of events|roadmap|milestones/i;

/**
 * Legacy synchronous regex classifier (kept UNCHANGED).
 */
export const classifyTopic = (topic) => {
    if (!topic) return { type: 'flowchart', confidence: 0.1 };
    const text = String(topic);

    if (BIOLOGY_TERMS.test(text))      return { type: 'biological',    confidence: 1.0 };
    if (TREE_TERMS.test(text))         return { type: 'tree',          confidence: 1.0 };
    if (GRID_TERMS.test(text))         return { type: 'grid',          confidence: 1.0 };
    if (LAYERED_TERMS.test(text))      return { type: 'layered',       confidence: 1.0 };
    if (CYCLIC_TERMS.test(text))       return { type: 'cyclic',        confidence: 1.0 };
    if (FLOWCHART_TERMS.test(text))    return { type: 'flowchart',     confidence: 0.9 };
    if (ARCHITECTURE_TERMS.test(text)) return { type: 'architecture',  confidence: 0.9 };
    if (TIMELINE_TERMS.test(text))     return { type: 'timeline',      confidence: 0.9 };

    // Keyword-intent fallbacks
    if (/structur|diagram|visual|show|draw/i.test(text))  return { type: 'flowchart',    confidence: 0.6 };
    if (/architect|design|system|network/i.test(text))    return { type: 'architecture', confidence: 0.6 };
    if (/layer|stack|model|protocol/i.test(text))         return { type: 'layered',      confidence: 0.6 };
    if (/cycle|loop|circular|phase/i.test(text))          return { type: 'cyclic',       confidence: 0.6 };

    // Default: always produce a flowchart — never cards
    return { type: 'flowchart', confidence: 0.3 };
};

// Rate-limiting throttle for fallback warnings (at most once per minute)
let lastWarnTime = 0;
function logFallbackWarning(reason) {
    const now = Date.now();
    if (now - lastWarnTime > 60000) {
        lastWarnTime = now;
        console.warn(`[ML Diagram Classifier Fallback] ${reason} - Falling back to regex classifier.`);
    }
}

const ROUTE_TO_LEGACY_TYPE = {
    mermaid: 'flowchart',
    bio_svg: 'biological',
    tree: 'tree',
    wumpus_grid: 'grid',
    none: 'none',
};

/**
 * Asynchronous ML classifier with regex fallback.
 */
export const classifyTopicML = async (topic) => {
    if (!topic || !String(topic).trim()) {
        return { type: 'none', confidence: 1.0, source: 'default-empty' };
    }

    const text = String(topic).trim();

    if (process.env.USE_ML_SERVICE === 'true') {
        try {
            const mlResult = await classifyDiagram(text);
            const route = mlResult?.route || 'none';
            const legacyType = ROUTE_TO_LEGACY_TYPE[route] || 'none';
            return {
                type: legacyType,
                confidence: typeof mlResult?.confidence === 'number' ? mlResult.confidence : 1.0,
                source: 'ml',
                probabilities: mlResult?.probabilities,
                backend: mlResult?.backend,
                model_version: mlResult?.model_version,
            };
        } catch (err) {
            logFallbackWarning(`ML service call failed (${err.message})`);
            return {
                ...classifyTopic(text),
                source: 'regex-fallback',
            };
        }
    }

    return {
        ...classifyTopic(text),
        source: 'regex-fallback',
    };
};
