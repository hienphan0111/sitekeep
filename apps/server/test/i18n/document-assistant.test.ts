import { expect, it, vi } from "vitest";
import { localAnswer, questionTerms } from "../../src/modules/documents/assistant.js";
const docs = [{ name: "IR-0001.pdf", version: 2, snippet: "Cao độ +3.60", id: "file", folder: "Shared", page: 1 }];

it("uses literal search terms for Vietnamese questions", () => {
  expect(questionTerms("Tìm hồ sơ ACC-TSR-ZZ-01-DR-A-0001")).toBe('"ACC-TSR-ZZ-01-DR-A-0001"');
  expect(questionTerms("Bản vẽ IR-0001 ở đâu?")).toBe('"IR-0001"');
  expect(questionTerms("Cao độ dầm là bao nhiêu?")).toBe('"Cao" "độ" "dầm"');
  expect(questionTerms("tìm hồ sơ ?")).toBe("");
});
it("does not contact cloud models and rejects invented references", async () => {
  const send = vi.fn(async (_url: string | URL | Request, _options?: RequestInit) => Response.json({message:{content:"Sai [9]"}}));
  expect(await localAnswer("model:cloud","Cao độ?",docs,send)).toBeNull();
  expect(await localAnswer("model","Cao độ?",[],send)).toBeNull();
  expect(await localAnswer("model","Cao độ?",[{ ...docs[0]!, snippet: undefined }],send)).toBeNull();
  expect(send).not.toHaveBeenCalled();
  expect(await localAnswer("model","Cao độ?",docs,send)).toBeNull();
  send.mockResolvedValueOnce(Response.json({message:{content:'{"ref":9}'}}));
  expect(await localAnswer("model","Cao độ?",docs,send)).toBeNull();
  send.mockResolvedValueOnce(Response.json({message:{content:'{"ref":1, "text":"Cao độ +9.99"}'}}));
  expect(await localAnswer("model","Cao độ?",docs,send)).toEqual("Cao độ +3.60 [1]");
  expect(send.mock.calls[0]?.[0]).toBe("http://127.0.0.1:11434/api/chat");
});
