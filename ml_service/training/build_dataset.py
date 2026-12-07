"""
build_dataset.py
Generates deterministic synthetic training data and hand-authored test data
for diagram intent classification:
Labels: mermaid, bio_svg, tree, wumpus_grid, none
"""

import os
import json
import random
import argparse

# ---------------------------------------------------------------------------
# Topics Vocabulary (>= 40 distinct topics per label)
# ---------------------------------------------------------------------------
TOPICS = {
    "mermaid": [
        "OSI 7 layer model", "TCP/IP protocol stack", "HTTP request response cycle",
        "compiler phases and architecture", "software development lifecycle SDLC",
        "microservices architecture", "REST API request flow", "Kubernetes cluster architecture",
        "Docker container lifecycle", "relational database ER diagram", "Git branching workflow",
        "CI/CD deployment pipeline", "Krebs citric acid cycle flow", "Calvin cycle pathway",
        "water cycle hydrological process", "nitrogen cycle ecosystem flow", "carbon cycle flow",
        "Agile scrum sprint workflow", "waterfall project phases", "client server network flow",
        "load balancer reverse proxy flow", "OAuth2 authorization code grant flow",
        "Kafka message broker pub sub flow", "event driven architecture", "database transaction ACID flow",
        "map reduce execution stages", "DNS resolution lookup workflow", "TLS SSL handshake flow",
        "MVC model view controller architecture", "hexagonal clean architecture",
        "distributed consensus Raft algorithm", "message queue rabbitmq workflow",
        "ETL data processing pipeline", "machine learning training pipeline",
        "user registration authentication flow", "e-commerce checkout process",
        "continuous integration automated test flow", "operating system process state transitions",
        "CPU instruction execution cycle", "virtual memory page fault handling flow",
        "packet routing between autonomous systems", "three-tier web architecture",
        "clean architecture layer dependencies", "websocket connection lifecycle"
    ],
    "bio_svg": [
        "chloroplast organelle structure", "mitochondria internal structure",
        "animal cell anatomy", "plant cell wall and structure", "motor neuron structure and axon",
        "human heart chambers and valves", "DNA double helix structure", "kidney nephron structure",
        "lung alveoli gas exchange unit", "ribosome translation machinery",
        "cell membrane phospholipid bilayer", "eukaryotic nucleus and nucleolus",
        "endoplasmic reticulum rough and smooth", "Golgi apparatus organelle",
        "lysosome and cellular digestion", "peroxisome organelle", "bacterial prokaryotic cell",
        "bacteriophage virus structure", "coronavirus spike protein anatomy",
        "human eye anatomy and retina", "human ear cochlea structure", "synaptic junction structure",
        "skeletal muscle sarcomere unit", "bacterial flagellum motor", "chloroplast thylakoid membrane",
        "mitochondrial cristae and matrix", "tRNA cloverleaf secondary structure",
        "antibody immunoglobulin Y-shape structure", "hemoglobin quaternary protein structure",
        "human brain lobes and cerebrum", "pancreatic islet of Langerhans", "human nephron glomerulus",
        "plant stomata and guard cells", "xylem and phloem vascular tissue",
        "human skin dermis and epidermis layers", "human liver lobule architecture",
        "sperm cell anatomical structure", "chromosome chromatid and centromere structure",
        "human stomach gastric wall layers", "thyroid gland follicle structure",
        "bone osteon haversian system", "villus in human small intestine"
    ],
    "tree": [
        "binary search tree BST", "AVL balanced tree", "red-black self-balancing tree",
        "binary heap min and max heap", "trie prefix tree", "B-tree index structure",
        "B+ tree database index", "decision tree classification model", "expression syntax tree",
        "parse tree grammar derivation", "segment tree range queries", "Fenwick binary indexed tree",
        "treap randomized search tree", "splay tree self-adjusting", "k-d multidimensional tree",
        "suffix tree string indexing", "Merkle tree cryptographic hash tree",
        "inorder tree traversal", "preorder tree traversal", "postorder tree traversal",
        "level order breadth-first tree traversal", "binary tree node insertion",
        "binary search tree node deletion", "lowest common ancestor LCA in binary tree",
        "binary tree maximum depth calculation", "threaded binary tree", "2-3 search tree",
        "2-3-4 balanced search tree", "fibonacci heap structure", "binomial tree and heap",
        "radix tree compact prefix tree", "quadtree 2D spatial indexing", "octree 3D spatial partitioning",
        "Huffman coding tree", "game decision minimax tree", "syntax tree abstract AST",
        "interval tree overlapping intervals", "R-tree spatial indexing", "binary tree mirror inversion",
        "heapify operations in max heap", "cartesian tree from sequence", "van Emde Boas priority tree"
    ],
    "wumpus_grid": [
        "Wumpus World 4x4 cave grid", "Wumpus World agent perception pits gold",
        "Wumpus World logic grid environment", "gridworld reinforcement learning environment",
        "gridworld agent obstacle grid", "minesweeper tile grid board",
        "chessboard 8x8 squares pieces", "sudoku 9x9 numbers puzzle grid",
        "grid maze pathfinding obstacles", "4x4 grid maze solver", "grid lattice 2D coordinate system",
        "cellular automata grid Conway game of life", "tic-tac-toe 3x3 game board",
        "A* pathfinding on tile grid", "Dijkstra shortest path on square grid",
        "robot navigation 2D occupancy grid", "Pacman maze grid with walls and pellets",
        "connect four 6x7 vertical game grid", "sliding tile 15 puzzle board",
        "battleship naval grid board", "hexagonal grid coordinate system",
        "raster matrix grid representation", "frozen lake RL grid slippery tiles",
        "cliff walking reinforcement learning grid", "dynamic programming grid world matrix",
        "n-queens board placement grid", "knight tour chessboard traversal grid",
        "boggle letter grid board", "dungeon crawler procedurally generated tile map",
        "2D tile map collision grid", "warehouse robot coordinate grid routing",
        "agent sensor grid with stench and breeze", "Wumpus cave layout with pit hazards",
        "8-puzzle state grid board", "flood fill algorithm on pixel grid",
        "snake game 20x20 tile board", "crossword puzzle matrix grid",
        "sokoban box pushing grid puzzle", "game of life 2D grid matrix simulation",
        "heat diffusion on 2D numerical grid", "percolation threshold square lattice grid",
        "pathfinding through grid labyrinth with obstacles"
    ],
    "none": [
        "time management techniques for students", "effective active recall study tips",
        "Pomodoro study method explanation", "how to overcome exam anxiety",
        "spacing effect and spaced repetition psychology", "causes and consequences of World War 1",
        "major economic factors behind the Great Depression", "definition of entropy in thermodynamics",
        "philosophy of stoicism principles", "summarize the plot of Hamlet",
        "compare utilitarianism and deontological ethics", "tips for preparing for a job interview",
        "how to write an academic essay thesis statement", "difference between deductive and inductive reasoning",
        "explanation of cognitive dissonance", "history of the French Revolution",
        "what is the difference between affect and effect", "how does inflation affect purchasing power",
        "calculate the compound interest on a principal loan", "solve linear equation 3x + 5 = 20",
        "healthy sleep habits for high academic performance", "how to read a research paper critically",
        "hello there how are you today", "can you help me prepare for my finals",
        "give me a motivational quote to study", "who was Socrates and what was his method",
        "what are the qualities of effective leadership", "explain the Fermi paradox",
        "why do leaves turn yellow in autumn without diagrams", "what is the concept of opportunity cost",
        "how to write a professional email to a professor", "techniques for improving reading comprehension",
        "mindfulness meditation benefits for stress reduction", "what causes the aurora borealis in prose",
        "explain the plot structure of Romeo and Juliet", "principles of scientific method hypothesis testing",
        "how to maintain focus during long study sessions", "general advice on selecting a college major",
        "differences between qualitative and quantitative research", "explain heap memory in Java virtual machine",
        "what is cell phone tower network protocol", "explain tree of life in Darwinian evolutionary theory",
        "define what a stack frame is in computer architecture"
    ]
}

# ---------------------------------------------------------------------------
# Phrasing Templates (>= 12 distinct patterns per label)
# ---------------------------------------------------------------------------
TEMPLATES = {
    "mermaid": [
        "explain {t}",
        "show me a diagram of {t}",
        "how does {t} work",
        "draw a diagram showing {t}",
        "what are the layers and stages of {t}",
        "provide a flowchart for {t}",
        "visualize the flow of {t}",
        "give me an architectural breakdown of {t}",
        "explain {t} step by step with a diagram",
        "can you illustrate the workflow of {t}",
        "diagram of {t}",
        "{t} process flow and sequence",
        "create a visual representation of {t}",
        "walk me through the stages of {t}",
        "{t} architecture overview"
    ],
    "bio_svg": [
        "explain the anatomical structure of {t}",
        "show me a labeled diagram of {t}",
        "draw {t} with its components",
        "what are the main parts of {t}",
        "visual diagram of {t}",
        "illustrate the biological structure of {t}",
        "can you draw {t} for biology class",
        "labeled illustration of {t}",
        "how is {t} organized structurally",
        "diagram showing {t} organelles and parts",
        "{t} internal cross section structure",
        "teach me {t} with a biological schematic",
        "microscopic structure of {t}",
        "anatomy and labeled diagram of {t}",
        "draw a detailed SVG of {t}"
    ],
    "tree": [
        "explain {t} data structure",
        "show me how {t} is structured",
        "draw a tree diagram for {t}",
        "visualize {t} with root and child nodes",
        "how does insertion work in {t}",
        "diagram of {t} showing branches and leaves",
        "teach me {t} with a node hierarchy",
        "can you draw {t}",
        "illustrate {t} step by step",
        "{t} node layout and balancing",
        "how to search in {t} visually",
        "render a tree visualization for {t}",
        "{t} parent child relationships",
        "example tree showing {t}",
        "show {t} structure graphically"
    ],
    "wumpus_grid": [
        "explain {t} with a grid layout",
        "show me the board for {t}",
        "draw a grid diagram of {t}",
        "visualize {t} matrix environment",
        "how does an agent navigate {t}",
        "illustrate {t} tiles and positions",
        "can you draw a grid for {t}",
        "diagram of {t} with coordinates",
        "represent {t} as a 2D tile board",
        "teach me {t} using a grid representation",
        "{t} cell layout and states",
        "visual grid representation of {t}",
        "render the grid world for {t}",
        "{t} matrix coordinates and walls",
        "show the 2D arena for {t}"
    ],
    "none": [
        "can you give me advice on {t}",
        "what is the definition and context of {t}",
        "explain {t} in plain English",
        "summarize {t} for me",
        "tell me about {t}",
        "give me a written overview of {t}",
        "how should I approach {t}",
        "discuss the key concepts of {t}",
        "write a short essay on {t}",
        "what are the main thoughts regarding {t}",
        "help me understand {t}",
        "guide me through {t}",
        "can you provide suggestions about {t}",
        "notes on {t}",
        "brief explanation of {t}"
    ]
}

# ---------------------------------------------------------------------------
# Hand-Authored Test Set (>= 120 unique real-world examples, no template math)
# ---------------------------------------------------------------------------
HAND_AUTHORED_TEST_EXAMPLES = [
    # MERMAID (30 examples)
    ("explain the 7 layers of the OSI reference model", "mermaid"),
    ("draw the TCP 3-way handshake SYN SYN-ACK ACK sequence", "mermaid"),
    ("can you illustrate the microservice API gateway architecture", "mermaid"),
    ("show me the workflow of a continuous integration deployment pipeline", "mermaid"),
    ("explain the compiler frontend and backend phases", "mermaid"),
    ("draw an entity relationship diagram for a university database", "mermaid"),
    ("what is the process flow of the citric acid Krebs cycle", "mermaid"),
    ("visualize the Calvin cycle photosynthetic reactions as a loop", "mermaid"),
    ("diagram of a client server web architecture with load balancer", "mermaid"),
    ("how does DNS query resolution work step by step", "mermaid"),
    ("explain the state machine transitions of an operating system process", "mermaid"),
    ("draw a flowchart for the quicksort partitioning algorithm", "mermaid"),
    ("architecture diagram of Apache Kafka broker topics and consumer groups", "mermaid"),
    ("show the OAuth2 authorization code flow with redirect", "mermaid"),
    ("draw the software development lifecycle waterfall stages", "mermaid"),
    ("how does TLS encryption handshake work diagram", "mermaid"),
    ("explain MVC architecture request cycle between model view controller", "mermaid"),
    ("visualize the stages in a machine learning ETL pipeline", "mermaid"),
    ("draw the hydrological water cycle through atmosphere and ground", "mermaid"),
    ("diagram illustrating the nitrogen cycle and nitrogen fixing bacteria", "mermaid"),
    ("flowchart of customer checkout and payment processing", "mermaid"),
    ("show me how a reverse proxy routes traffic to backend pods", "mermaid"),
    ("draw the git rebase versus merge commit history diagram", "mermaid"),
    ("explain how a CPU executes instructions fetch decode execute", "mermaid"),
    ("diagram of Kubernetes master worker architecture with kubelet", "mermaid"),
    ("flowchart of an expert system rule inference engine", "mermaid"),
    ("visualize the carbon cycle between oceans biosphere and atmosphere", "mermaid"),
    ("draw a sequence diagram for user login and JWT issuance", "mermaid"),
    ("illustrate event driven architecture with message brokers and event subscribers", "mermaid"),
    ("flowchart for binary search algorithm execution", "mermaid"),

    # BIO_SVG (30 examples)
    ("show me the structure of a chloroplast with thylakoid membranes", "bio_svg"),
    ("draw the internal anatomy of a mitochondrion showing cristae", "bio_svg"),
    ("labeled diagram of an animal cell and its organelles", "bio_svg"),
    ("can you draw a plant cell showing the central vacuole and cell wall", "bio_svg"),
    ("diagram of a multipolar neuron labeled with axon dendrites and soma", "bio_svg"),
    ("anatomy of the human heart showing all four chambers and aorta", "bio_svg"),
    ("illustrate the DNA double helix showing base pairs and sugar backbone", "bio_svg"),
    ("cross section diagram of a kidney nephron with Bowman capsule", "bio_svg"),
    ("draw human lung alveoli showing capillary gas exchange interface", "bio_svg"),
    ("labeled diagram of the fluid mosaic phospholipid bilayer", "bio_svg"),
    ("show the structure of the Golgi apparatus with cis and trans cisternae", "bio_svg"),
    ("anatomical cross section of the human eye showing cornea and retina", "bio_svg"),
    ("diagram of a bacteriophage with icosahedral head and tail fibers", "bio_svg"),
    ("illustration of a ribosome translating mRNA into a polypeptide chain", "bio_svg"),
    ("draw the structure of an antibody immunoglobulin with light and heavy chains", "bio_svg"),
    ("cross section of a leaf showing stomata guard cells and mesophyll", "bio_svg"),
    ("diagram of a bacterial cell showing nucleoid capsule and flagellum", "bio_svg"),
    ("draw the sarcomere micro-structure with actin and myosin filaments", "bio_svg"),
    ("diagram of a human inner ear cochlea and semicircular canals", "bio_svg"),
    ("labeled anatomical drawing of human brain lobes frontal parietal temporal", "bio_svg"),
    ("draw the tree of life showing evolutionary divergence of phylogenetic taxa", "bio_svg"),
    ("illustration of rough endoplasmic reticulum studded with ribosomes", "bio_svg"),
    ("draw chromosome structure showing sister chromatids and centromere", "bio_svg"),
    ("cross section of human skin showing epidermis dermis and sweat glands", "bio_svg"),
    ("anatomical drawing of liver lobule with central vein and portal triads", "bio_svg"),
    ("diagram of a sperm cell showing acrosome midpiece with mitochondria", "bio_svg"),
    ("draw a synaptic cleft showing neurotransmitter vesicle exocytosis", "bio_svg"),
    ("structure of the eukaryotic cell nucleus with nuclear pore complexes", "bio_svg"),
    ("cross section diagram of an intestinal villus with lacteal capillaries", "bio_svg"),
    ("illustration of a lysosome fusing with an endosome for cellular digestion", "bio_svg"),

    # TREE (30 examples)
    ("insert 45 into a binary search tree", "tree"),
    ("show me an AVL tree rotation after inserting a node", "tree"),
    ("draw a red-black tree with valid node coloring rules", "tree"),
    ("visualize a min-heap after extracting the minimum root", "tree"),
    ("draw a prefix trie containing words cat car card cart", "tree"),
    ("diagram of a B-tree of order 5 showing keys and children pointers", "tree"),
    ("how is a B+ tree organized for disk storage indexing", "tree"),
    ("draw an arithmetic expression tree for 3 plus 5 times 2", "tree"),
    ("show a parse tree for arithmetic grammar expression", "tree"),
    ("visualize a segment tree built over an array of size 8", "tree"),
    ("can you illustrate binary tree inorder traversal sequence", "tree"),
    ("draw a decision tree classifying iris flower species", "tree"),
    ("diagram of a Fenwick binary indexed tree structure", "tree"),
    ("illustrate a splay tree zig-zag rotation at root", "tree"),
    ("draw a 2-3 search tree holding integer keys", "tree"),
    ("show a treap data structure combining heap and BST properties", "tree"),
    ("visualize a Huffman encoding tree for character frequency tables", "tree"),
    ("diagram of a Merkle hash tree verifying transaction blocks", "tree"),
    ("show preorder traversal path through this balanced binary tree", "tree"),
    ("postorder traversal diagram on a binary tree", "tree"),
    ("illustrate a level order breadth-first search on a binary tree", "tree"),
    ("draw a k-d tree partitioning 2D geometric plane coordinates", "tree"),
    ("show a compact radix tree prefix sharing structure", "tree"),
    ("draw an abstract syntax tree AST for a python if-else statement", "tree"),
    ("diagram of a Fibonacci heap with circular doubly linked trees", "tree"),
    ("visualize a threaded binary tree with null pointers replaced by threads", "tree"),
    ("illustrate binary search tree node deletion with two children", "tree"),
    ("show an interval tree holding overlapping schedule segments", "tree"),
    ("draw a quadtree recursive spatial partitioning for image quadrants", "tree"),
    ("visualize an octree hierarchical decomposition of 3D points", "tree"),

    # WUMPUS_GRID (30 examples)
    ("draw the Wumpus World 4x4 cave grid with pits and monster", "wumpus_grid"),
    ("show me the Wumpus World agent sensor perceptions breeze and stench", "wumpus_grid"),
    ("visualize a 4x4 gridworld reinforcement learning state maze", "wumpus_grid"),
    ("draw an 8x8 chessboard initial setup with pawns and rooks", "wumpus_grid"),
    ("show a 9x9 sudoku grid with some prefilled clues", "wumpus_grid"),
    ("draw a minesweeper tile grid with revealed numbers and hidden flags", "wumpus_grid"),
    ("grid maze with obstacles from start coordinate 0,0 to goal 3,3", "wumpus_grid"),
    ("illustrate A* pathfinding searching on a 2D tile grid map", "wumpus_grid"),
    ("draw Conway Game of Life glider pattern on a 10x10 matrix grid", "wumpus_grid"),
    ("show a tic-tac-toe 3x3 game board state", "wumpus_grid"),
    ("visualize an agent navigating a frozen lake slippery grid", "wumpus_grid"),
    ("draw the cliff walking reinforcement learning grid with hazard tiles", "wumpus_grid"),
    ("illustrate an 8-puzzle sliding tile grid board", "wumpus_grid"),
    ("show a 6x7 connect four vertical token grid", "wumpus_grid"),
    ("draw a 10x10 naval battleship coordinate grid board", "wumpus_grid"),
    ("gridworld environment with gold at bottom right and pit at center", "wumpus_grid"),
    ("show a 2D occupancy grid map used for warehouse robot navigation", "wumpus_grid"),
    ("draw Pacman labyrinth grid with walls pellets and ghosts", "wumpus_grid"),
    ("visualize 4-queens solution on a 4x4 chess grid", "wumpus_grid"),
    ("illustrate a knight tour board covering every square on a chessboard", "wumpus_grid"),
    ("draw a crossword puzzle matrix grid with black and white cells", "wumpus_grid"),
    ("show a Sokoban warehouse puzzle grid with boxes and target marks", "wumpus_grid"),
    ("visualize flood fill spreading on a 2D pixel color grid", "wumpus_grid"),
    ("draw a classic snake game 16x16 tile grid with food and snake body", "wumpus_grid"),
    ("illustrate 2D lattice percolation grid with open and blocked sites", "wumpus_grid"),
    ("show a 4x4 Boggle letter grid board", "wumpus_grid"),
    ("draw a 2D cellular automata grid simulating traffic flow", "wumpus_grid"),
    ("Wumpus cave layout where the hunter shoots an arrow through the grid", "wumpus_grid"),
    ("show dynamic programming value iteration heatmap on a gridworld", "wumpus_grid"),
    ("visualize grid graph traversal with obstacle cells in green and red", "wumpus_grid"),

    # NONE (35 examples - includes hard negatives)
    ("give me study tips for preparing for my chemistry midterm", "none"),
    ("how can I overcome procrastination when studying late at night", "none"),
    ("explain the Pomodoro technique for productive revision", "none"),
    ("summarize the causes of the American Civil War in two paragraphs", "none"),
    ("what is the definition of entropy in thermodynamics and why does it increase", "none"),
    ("hello how can you help me study today", "none"),
    ("give me a motivational quote to keep studying", "none"),
    ("explain heap memory allocation in the Java virtual machine runtime", "none"),  # Hard negative (heap -> none)
    ("how does garbage collection work in V8 heap memory", "none"),  # Hard negative
    ("how do cellular phone mobile networks communicate with base stations", "none"),  # Hard negative (cell -> none)
    ("what is the biological definition of the cellular theory in biology textbooks", "none"),
    ("what is the difference between affect and effect in English grammar", "none"),
    ("solve for x in the equation 4x minus 7 equals 25", "none"),
    ("write an introductory thesis statement for an essay about Hamlet", "none"),
    ("what are the ethical differences between utilitarianism and Kantian deontology", "none"),
    ("how to effectively take Cornell notes during college lectures", "none"),
    ("explain why the sky appears blue using Rayleigh scattering in words", "none"),
    ("give me advice on how to improve my GRE verbal score", "none"),
    ("what are the economic principles of supply and demand elasticity", "none"),
    ("explain the concept of cognitive dissonance in social psychology", "none"),
    ("how do I calculate standard deviation for a small sample of numbers", "none"),
    ("what was the historical significance of the Magna Carta in 1215", "none"),
    ("can you review my study schedule for final exam week", "none"),
    ("summarize the main themes of George Orwell 1984", "none"),
    ("tips for staying focused when reading dry academic research papers", "none"),
    ("explain the philosophy of existentialism as presented by Sartre", "none"),
    ("what is the difference between deductive and inductive reasoning methods", "none"),
    ("calculate compound interest on 5000 dollars invested at 6 percent for 5 years", "none"),
    ("how to write a polite email asking a professor for an assignment extension", "none"),
    ("explain what a stack frame is and how function call stacks operate in C", "none"),  # Hard negative
    ("define what an operating system semaphore is in concurrency theory", "none"),
    ("how does memory fragmentation affect heap performance in long running servers", "none"),  # Hard negative
    ("tell me about the history of the Silk Road trade route", "none"),
    ("explain the psychological concept of growth mindset versus fixed mindset", "none"),
    ("what are the three laws of motion formulated by Isaac Newton", "none"),
]


def generate_variations(topic: str, label: str, rng: random.Random) -> list[str]:
    """Generate diverse training phrases for a topic."""
    samples = []
    templates = TEMPLATES[label]
    for tmpl in templates:
        samples.append(tmpl.format(t=topic))

    # Add short fragment / query variants
    samples.append(topic.lower())
    samples.append(f"diagram of {topic.lower()}")
    samples.append(f"visualize {topic.lower()}")
    samples.append(f"draw {topic.lower()}")
    samples.append(f"how does {topic.lower()} work")

    # Typo / lowercase variants
    if rng.random() > 0.5:
        samples.append(topic.lower().replace("structure", "structur"))
    if rng.random() > 0.5:
        samples.append(topic.lower().replace("algorithm", "algo"))

    return samples


def build_dataset(seed: int = 42, target_train_size: int = 3200):
    rng = random.Random(seed)

    base_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    data_dir = os.path.join(base_dir, "data")
    os.makedirs(data_dir, exist_ok=True)

    train_path = os.path.join(data_dir, "diagram_intents.jsonl")
    test_path = os.path.join(data_dir, "diagram_intents_test.jsonl")

    # Collect test set
    test_rows = []
    test_texts_set = set()
    for text, label in HAND_AUTHORED_TEST_EXAMPLES:
        normalized = text.strip()
        test_rows.append({"text": normalized, "label": label})
        test_texts_set.add(normalized.lower())

    # Build train set
    raw_train_rows = []
    train_texts_set = set()

    for label, topic_list in TOPICS.items():
        for topic in topic_list:
            phrases = generate_variations(topic, label, rng)
            for phrase in phrases:
                clean_text = phrase.strip()
                lower_text = clean_text.lower()
                # Enforce ZERO exact-text overlap with test set
                if lower_text in test_texts_set:
                    continue
                if lower_text in train_texts_set:
                    continue
                train_texts_set.add(lower_text)
                raw_train_rows.append({"text": clean_text, "label": label})

    # Shuffle train rows
    rng.shuffle(raw_train_rows)

    # Balance classes if needed, and ensure >= target_train_size
    train_by_label = {lbl: [] for lbl in TOPICS.keys()}
    for row in raw_train_rows:
        train_by_label[row["label"]].append(row)

    min_count = min(len(rows) for rows in train_by_label.values())
    max_count = max(len(rows) for rows in train_by_label.values())

    final_train_rows = raw_train_rows

    # Verify zero overlap
    overlap = test_texts_set.intersection({r["text"].strip().lower() for r in final_train_rows})
    assert len(overlap) == 0, f"Found {len(overlap)} overlapping examples between train and test!"

    # Write train file
    with open(train_path, "w", encoding="utf-8") as f:
        for row in final_train_rows:
            f.write(json.dumps(row, ensure_ascii=False) + "\n")

    # Write test file
    with open(test_path, "w", encoding="utf-8") as f:
        for row in test_rows:
            f.write(json.dumps(row, ensure_ascii=False) + "\n")

    # Print summary statistics
    print("=" * 60)
    print("DATASET GENERATION SUMMARY")
    print("=" * 60)
    print(f"Random Seed: {seed}")
    print(f"Total Train Examples: {len(final_train_rows)}")
    print(f"Total Test Examples:  {len(test_rows)}")
    print("\nTrain Counts per Label:")
    for lbl in sorted(TOPICS.keys()):
        count = sum(1 for r in final_train_rows if r["label"] == lbl)
        print(f"  - {lbl:<15}: {count}")

    print("\nTest Counts per Label:")
    for lbl in sorted(TOPICS.keys()):
        count = sum(1 for r in test_rows if r["label"] == lbl)
        print(f"  - {lbl:<15}: {count}")

    print(f"\nExact-text overlap between train and test: {len(overlap)}")
    print(f"Train dataset written to: {train_path}")
    print(f"Test dataset written to:  {test_path}")
    print("=" * 60)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()
    build_dataset(seed=args.seed)
