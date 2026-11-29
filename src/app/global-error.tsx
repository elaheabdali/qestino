"use client";

/**
 * Last-resort error boundary (Phase 9): if the locale layout itself
 * fails, this replaces the whole document — so it renders its own
 * <html>/<body>, cannot rely on providers or translations, and keeps
 * its copy bilingual and its styling inline.
 */
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="fa" dir="rtl">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontFamily: "system-ui, sans-serif",
          background: "#f6f8fb",
          color: "#0b1f3a",
          padding: "1rem",
        }}
      >
        <main style={{ maxWidth: "28rem", textAlign: "center" }}>
          <h1 style={{ fontSize: "1.5rem", fontWeight: 800 }}>خطایی رخ داد</h1>
          <p style={{ color: "#51637c", lineHeight: 1.9 }}>خطای غیرمنتظره‌ای رخ داد. دوباره تلاش کنید.</p>
          <p style={{ color: "#51637c", lineHeight: 1.7 }} dir="ltr" lang="en">
            Something went wrong. Please try again.
          </p>
          <button
            type="button"
            onClick={reset}
            style={{
              marginTop: "1.5rem",
              borderRadius: "999px",
              border: "none",
              background: "#0e7c7b",
              color: "#fff",
              padding: "0.75rem 1.5rem",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            تلاش دوباره · Try again
          </button>
        </main>
      </body>
    </html>
  );
}
