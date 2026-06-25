/**
 * DiagramClassifier.js
 * Keyword-based intent classifier for educational diagram routing.
 * Returns a diagram type that maps directly to a frontend renderer.
 * 
 * Priority order matters — more specific rules first.
 */

const BIOLOGY_TERMS = /chloroplast|mitochondria|cell|organelle|nucleus|dna|rna|protein|virus|bacteria|anatomy|heart|brain|lung|neuron|ribosome|photosynthesis|membrane|chromosome|enzyme|hormone|tissue|plant cell|animal cell|prokaryote|eukaryote/i;

const TREE_TERMS = /binary search tree|bst|avl tree|red.?black tree|b\+?tree|heap|trie|decision tree|parse tree|syntax tree|expression tree|segment tree|binary tree|tree traversal|inorder|preorder|postorder/i;

const GRID_TERMS = /wumpus world|matrix|grid|chessboard|game board|sudoku|lattice|adjacency matrix/i;

const LAYERED_TERMS = /osi model|tcp.?ip|iot architecture|7.layer|seven.layer|protocol stack|network layer|internet layer|transport layer|application layer|presentation layer|session layer|data link|physical layer/i;

const CYCLIC_TERMS = /krebs cycle|calvin cycle|cell cycle|nitrogen cycle|water cycle|carbon cycle|mitosis|meiosis|circular|life cycle|feedback loop|recursion diagram/i;

const FLOWCHART_TERMS = /flowchart|workflow|compiler|algorithm|expert system|decision flow|process flow|sdlc|agile|waterfall|pipeline steps|step.?by.?step|how does .+ work/i;

const ARCHITECTURE_TERMS = /system design|microservices|cloud architecture|distributed system|rest api|client.?server|load balancer|message queue|kafka|kubernetes|docker|database design|er diagram|entity relationship|class diagram|uml/i;

const TIMELINE_TERMS = /timeline|history of|evolution of|chronology|sequence of events|roadmap|milestones/i;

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
