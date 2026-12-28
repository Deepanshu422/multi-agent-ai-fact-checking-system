import type {
    FactCheckRequest,
    FactCheckState,
    GraphNodeName,
    ResumeRequest,
    SseStreamEvent,
    ThreadStatusResponse,
} from "../types/factCheck";

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/$/, "");

// Custom error class carrying HTTP status codes and FastAPI's `detail` message.

export class ApiClientError extends Error {
    readonly status: number;

    constructor(message: string, status: number) {
        super(message);
        this.name = "ApiClientError";
        this.status = status;
    }
}

// Helper to extract a readable error message from FastAPI JSON error responses.

async function parseErrorResponse(response: Response): Promise<ApiClientError> {
    try {
        // treating incoming network josn as unknown

        const raw: unknown = await response.json();

        // checking 'raw' is a real object & has a 'detail' property
        if (typeof raw === "object" && raw !== null && "detail" in raw) {
            const detail = (raw as { detail: unknown }).detail;

            // if 'detail' a normal strin, return it
            if (typeof detail === "string" && detail.trim()) {
                return new ApiClientError(detail, response.status);
            }

            // if 'detail' an array of FastAPI 422 validation errors
            if (Array.isArray(detail)) {
                const messages = detail.map((item) => {

                    // pull out the `.msg` text from each error object in the array
                    if (typeof item === "object" && item !== null && "msg" in item) {
                        const msg = (item as { msg: unknown }).msg;
                        return typeof msg === "string" ? msg : null;
                    }
                    return null;
                }).filter((msg): msg is string => msg !== null);

                if (messages.length > 0) {
                    return new ApiClientError(messages.join("; "), response.status);
                }
            }

        }

        return new ApiClientError(
            `Request failed with status ${response.status}`,
            response.status
        );
    }
    catch {
        return new ApiClientError(
            `Request failed with status ${response.status}`,
            response.status
        );
    }
}

// Parse a single raw SSE block (lines between \n\n delimiters) into a typed SseStreamEvent.

function parseSseBlock(rawBlock: string) : SseStreamEvent | null {

    const lines = rawBlock.split(/\r?\n/);
    let eventName = "message";
    const dataLines: string[] = [];

    for (const line of lines) {
        if (line.startsWith("event:")){
            eventName = line.slice("event:".length).trim();
        } else if (line.startsWith("data:")) {
            dataLines.push(line.slice("data:".length).trim());
        }
    }

    if (dataLines.length === 0) {
        return null;
    }

    const jsonText = dataLines.join("\n");
    const parsedData = JSON.parse(jsonText);

    switch (eventName) {
        case "session_started":
            return {
                event: "session_started",
                data: parsedData as { thread_id: string; claim: string; },
            };
        case "node_update":
            return {
                event: "node_update",
                data: parsedData as {
                    thread_id: string;
                    node: GraphNodeName;
                    update: Partial<FactCheckState>
                },
            };
        case "hitl_required":
            return {
                event: "hitl_required",
                data: parsedData as {
                    thread_id: string;
                    status: "AWAITING_HUMAN_REVIEW";
                    state: FactCheckState;
                },
            };
        case "completed":
            return {
                event:"completed",
                data: parsedData as {
                    thread_id: string;
                    status: "COMPLETED";
                    state: FactCheckState;
                },
            };
        case "error":
            return {
                event: "error",
                data: parsedData as {
                    thread_id: string;
                    detail: string;
                },
            };
        default:
            return null;
    }
}

// Open a POST Server-Sent Events (SSE) stream to /api/fact-check/stream.
// Invokes `onEvent` sequentially as each LangGraph superstep completes or pauses for HITL.

export async function streamFactCheck(
    payload: FactCheckRequest,
    onEvent: (event: SseStreamEvent) => void,
    signal?: AbortSignal
): Promise<void> {
    
    const response = await fetch(`${API_BASE_URL}/api/fact-check/stream`, {

        method: "POST",
        headers: {
            "Content-Type": "application/json",
            Accept: "text/event-stream",
        },
        body: JSON.stringify(payload),
        signal,
    });

    if (!response.ok) {
        throw await parseErrorResponse(response);
    }

    if (!response.body) {
        throw new ApiClientError("Server returned an empty response stream.", 500);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder("utf-8");
    let buffer = "";

    try {
        while(true) {
            const { value, done } = await reader.read();
            if (done) {
                break;
            }

            // Decode incoming bytes while preserving incomplete multi-byte UTF-8 characters
            buffer += decoder.decode(value, { stream: true});

            // SSE events are separated by a blank line (\n\n or \r\n\r\n)
            const frames = buffer.split(/\r?\n\r?\n/);

            // Keep the trailing incomplete fragment in the buffer for the next chunk
            buffer = frames.pop() ?? "";

            for (const frame of frames) {
                const trimmed = frame.trim();

                if (!trimmed || trimmed.startsWith(":")) {
                    // Ignore empty lines and SSE keep-alive ping comments (": ping")
                    continue;
                }

                const parsedEvent = parseSseBlock(trimmed);
                if (parsedEvent) {
                    onEvent(parsedEvent);
                }
            }
        }

        // Flush any remaining buffered frame when the stream closes
        const leftover = buffer.trim();
        if (leftover && !leftover.startsWith(":")) {
        const parsedEvent = parseSseBlock(leftover);
        if (parsedEvent) {
            onEvent(parsedEvent);
        }
        }
    } 
    finally {
        reader.releaseLock();
    }
}

/**
 * Fetch the persisted Supabase checkpoint state for an existing thread_id.
 * Useful when refreshing the browser mid-review.
 */

export async function getThreadState(
    threadId:string
): Promise<ThreadStatusResponse> {

    const response = await fetch(`${API_BASE_URL}/api/fact-check/${encodeURIComponent(threadId)}`);
    if (!response.ok) {
        throw await parseErrorResponse(response);
    }
    return (await response.json()) as ThreadStatusResponse;
}

/**
 * Submit a human editor's approval or verdict override to resume a paused HITL thread.
 */
export async function resumeHumanReview(
  threadId: string,
  payload: ResumeRequest
): Promise<ThreadStatusResponse> {
  const response = await fetch(
    `${API_BASE_URL}/api/fact-check/${encodeURIComponent(threadId)}/resume`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    }
  );

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return (await response.json()) as ThreadStatusResponse;
}

