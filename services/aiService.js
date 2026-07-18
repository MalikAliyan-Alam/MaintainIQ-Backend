const { GoogleGenerativeAI, SchemaType } = require('@google/generative-ai');
const { z } = require('zod');

// Zod Schema to validate AI output
const triageSchema = z.object({
  title: z.string(),
  category: z.string(),
  priority: z.enum(['Low', 'Medium', 'High', 'Critical']),
  possibleCauses: z.array(z.string()),
  initialChecks: z.array(z.string()),
  recurringPatternWarning: z.string(),
});

// Gemini Schema for Structured JSON Output
const geminiResponseSchema = {
  type: SchemaType.OBJECT,
  properties: {
    title: { type: SchemaType.STRING },
    category: { type: SchemaType.STRING },
    priority: {
      type: SchemaType.STRING,
      enum: ['Low', 'Medium', 'High', 'Critical'],
    },
    possibleCauses: {
      type: SchemaType.ARRAY,
      items: { type: SchemaType.STRING },
    },
    initialChecks: {
      type: SchemaType.ARRAY,
      items: { type: SchemaType.STRING },
    },
    recurringPatternWarning: { type: SchemaType.STRING },
  },
  required: ['title', 'category', 'priority', 'possibleCauses', 'initialChecks', 'recurringPatternWarning'],
};

async function triageIssue(complaint, assetContext) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured.');
  }

  const genAI = new GoogleGenerativeAI(apiKey);
  const model = genAI.getGenerativeModel({
    model: 'gemini-2.0-flash',
    generationConfig: {
      responseMimeType: 'application/json',
      responseSchema: geminiResponseSchema,
    },
  });

  const formattedHistory = assetContext.histories && assetContext.histories.length > 0
    ? assetContext.histories.map(h => `- [${new Date(h.timestamp).toLocaleDateString()}] ${h.action}`).join('\n')
    : 'No recent maintenance/repair history recorded.';

  const prompt = `
You are an expert AI maintenance coordinator helper. Your job is to triage equipment issues reported by staff.

ASSET CONTEXT:
- Code: ${assetContext.code}
- Name: ${assetContext.name}
- Category: ${assetContext.category}
- Location: ${assetContext.location}
- Condition: ${assetContext.condition}
- Recent Lifecycle History:
${formattedHistory}

USER'S COMPLAINT:
"${complaint}"

YOUR ASSIGNMENT:
Generate a structured triage response containing:
1. A concise title summarizing the reported incident.
2. A refined issue category (e.g. electrical, mechanical, plumbing, structural, HVAC, software, security).
3. Priority level (Low, Medium, High, Critical) based on the asset importance, location, condition, and hazard level.
4. Possible causes (at least 1-3 reasons why this could be happening).
5. Safe initial checks that the user or inspector can perform.
6. A warning indicator for recurring patterns if the history logs indicate the same issue occurred recently.

CRITICAL SAFETY RULES:
- NEVER give instructions for hazardous activities.
- DO NOT tell the user to open high-voltage panels, repair gas lines, operate near exposed fire, or perform dangerous electrical wiring.
- If the complaint suggests any dangerous gas leak, fire danger, major flood, structural collapse risk, or electrical hazard, you MUST immediately list "Evacuate the area or contact a qualified licensed technician immediately" as an initial check, elevate the priority to Critical or High, and flag the hazard clearly.

Return only a valid JSON object matching the requested schema.
`;

  let timeoutHandle;
  const timeoutPromise = new Promise((_, reject) => {
    timeoutHandle = setTimeout(() => {
      const err = new Error('AI request timed out.');
      err.code = 'AI_TIMEOUT';
      reject(err);
    }, 8000);
  });

  try {
    const apiCallPromise = model.generateContent(prompt);

    // Race the API call against the timeout
    const result = await Promise.race([apiCallPromise, timeoutPromise]);
    clearTimeout(timeoutHandle);
    const responseText = result.response.text();
    
    let parsedData;
    try {
      parsedData = JSON.parse(responseText);
    } catch (parseErr) {
      const err = new Error('Failed to parse Gemini response as JSON.');
      err.code = 'AI_INVALID_RESPONSE';
      throw err;
    }

    // Validate parsed output using Zod
    const validation = triageSchema.safeParse(parsedData);
    if (!validation.success) {
      const err = new Error('Gemini response did not conform to the expected schema.');
      err.code = 'AI_INVALID_RESPONSE';
      err.details = validation.error.format();
      throw err;
    }

    return validation.data;
  } catch (error) {
    clearTimeout(timeoutHandle);
    if (error.code === 'AI_TIMEOUT' || error.code === 'AI_INVALID_RESPONSE') {
      throw error;
    }
    // Any other error from GoogleGenerativeAI is treated as AI_SERVICE_ERROR
    const serviceError = new Error(error.message || 'Gemini API call failed.');
    serviceError.code = 'AI_SERVICE_ERROR';
    throw serviceError;
  }
}

module.exports = {
  triageIssue,
};
