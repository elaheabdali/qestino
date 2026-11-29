import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AiUnavailableError, extractNationalCardFields } from "./client";

/**
 * Phase 6 AI client tests with a mocked fetch — no network, no key.
 * The four contract cases: success, invalid JSON → unavailable,
 * checksum-failing nationalId dropped (field-level honesty),
 * missing env → unavailable without any fetch.
 */

const IMAGE = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";

function stubFetchOk(content: string) {
  const fetchMock = vi.fn(async () => ({
    ok: true,
    status: 200,
    json: async () => ({ choices: [{ message: { content } }] }),
  }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

beforeEach(() => {
  process.env.AI_API_KEY = "test-key";
  process.env.AI_BASE_URL = "https://api.example.test/v1";
  process.env.AI_MODEL = "vision-test";
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.AI_API_KEY;
  delete process.env.AI_BASE_URL;
  delete process.env.AI_MODEL;
});

describe("extractNationalCard", () => {
  it("returns the parsed suggestion on success and sends the image + auth header", async () => {
    const fetchMock = stubFetchOk(
      JSON.stringify({ fullName: "Elahe Abdali", nationalId: "1234567891", birthDate: "1370/01/01" }),
    );
    const result = await extractNationalCardFields(IMAGE);
    expect(result.suggestion).toEqual({ fullName: "Elahe Abdali", nationalId: "1234567891", birthDate: "1370/01/01" });
    expect(result.nationalIdDropped).toBe(false);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.example.test/v1/chat/completions");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer test-key");
    expect(init.body as string).toContain(IMAGE);
  });

  it("treats a non-JSON model reply as unavailable", async () => {
    stubFetchOk("the card shows a person named ...");
    await expect(extractNationalCardFields(IMAGE)).rejects.toBeInstanceOf(AiUnavailableError);
  });

  it("drops a nationalId that fails the Iranian checksum but keeps the other fields", async () => {
    stubFetchOk(JSON.stringify({ fullName: "Elahe Abdali", nationalId: "1234567890", birthDate: "1370/01/01" }));
    const result = await extractNationalCardFields(IMAGE);
    expect(result.nationalIdDropped).toBe(true);
    expect(result.suggestion.nationalId).toBeUndefined();
    expect(result.suggestion.fullName).toBe("Elahe Abdali");
    expect(result.suggestion.birthDate).toBe("1370/01/01");
  });

  it("is unavailable without an API key and never calls fetch", async () => {
    delete process.env.AI_API_KEY;
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(extractNationalCardFields(IMAGE)).rejects.toBeInstanceOf(AiUnavailableError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("maps an HTTP error from the provider to unavailable", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) })),
    );
    await expect(extractNationalCardFields(IMAGE)).rejects.toBeInstanceOf(AiUnavailableError);
  });
});
