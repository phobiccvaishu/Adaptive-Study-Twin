/**
 * Universal Schema Generator for Adaptive Study Twin
 * Dynamically generates visual JSON schemas using AI.
 */

export const generateSchema = async (type, topic, genAI, modelName = "gemini-1.5-flash") => {
  console.log(`[SchemaGen] 🚀 Generating ${type} schema for: ${topic}`);

  const typePrompts = {
    tree: "Generate a recursive JSON structure for a Binary Tree or Hierarchy. Format: { root: { val: string, left: { val, ... }, right: { val, ... } } }.",
    grid: "Generate a 4x4 grid state. Format: { size: 4, agent: [x,y], wumpus: [x,y], pits: [[x,y]], gold: [x,y], percepts: {} }.",
    biological: "Generate a biological structure map. Format: { title: string, structures: [{ id, label, x, y, width, height, color, shape: 'ellipse'|'rect'|'circle', description, children: [] }] }. Positions (x,y) should be within 0-800 and 0-500.",
    flowchart: "Generate a Mermaid.js flowchart (graph TD or LR). Return JSON: { code: string }.",
    layered: "Generate a Mermaid.js vertical stack (graph TD) for layers. Format: L1[Layer 1 Name] --> L2[Layer 2 Name] --> ... . Use Mermaid style directives to color each layer uniquely (e.g., style L1 fill:#f96,stroke:#333). Keep node text short; do not include long descriptions.",
    cyclic: "Generate a Mermaid.js cyclic feedback loop. Return JSON: { code: string }.",
    architecture: "Generate a Mermaid.js system architecture diagram. Return JSON: { code: string }.",
    timeline: "Generate a Mermaid.js timeline. Return JSON: { code: string }.",
    process: "Generate a Mermaid.js sequence or flowchart for a technical process. Return JSON: { code: string }.",
    comparison: "Generate a comparative infographic. Format: { title: string, cards: [{ icon: string from Lucide, title: string, description: string }] }.",
    concept: "Generate a conceptual overview. Format: { title: string, cards: [{ icon: string from Lucide, title: string, description: string }] }."
  };

  const systemPrompt = `You are a Visual Schema Generator. 
  Topic: ${topic}
  Visual Type: ${type}
  Task: ${typePrompts[type] || typePrompts.concept}
  
  RULES:
  1. Return ONLY valid JSON.
  2. No markdown code blocks.
  3. No explanations.
  4. Ensure educational accuracy for ${topic}.`;

  try {
    const model = genAI.getGenerativeModel({ model: modelName });
    const result = await model.generateContent(systemPrompt);
    const response = await result.response;
    let text = response.text().replace(/```json/g, '').replace(/```/g, '').trim();
    
    // Find first { and last } to ensure valid JSON
    const firstBrace = text.indexOf('{');
    const lastBrace = text.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace !== -1) {
        text = text.substring(firstBrace, lastBrace + 1);
    }

    const schema = JSON.parse(text);
    console.log(`[SchemaGen] ✅ Successfully generated ${type} schema.`);
    return schema;
  } catch (err) {
    console.error(`[SchemaGen] ❌ Failed to generate ${type} schema:`, err.message);
    
    // Safety Fallback Schema
    return {
      title: topic,
      cards: [{ icon: "AlertCircle", title: "Visualization Failed", description: "The AI was unable to generate a structured diagram for this topic." }]
    };
  }
};
