import Link from "next/link";

/**
 * Root 404 fallback (Phase 9) for paths outside any locale segment
 * (e.g. /typo). There is no locale context out here — and no root
 * layout — so this page renders its own document shell and speaks
 * both of the product's languages, default-locale first.
 */
export default function RootNotFound() {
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
          <p style={{ fontSize: "3rem", fontWeight: 900, color: "#51637c", margin: 0 }} aria-hidden>
            404
          </p>
          <h1 style={{ fontSize: "1.5rem", fontWeight: 800, marginTop: "0.75rem" }}>صفحه پیدا نشد</h1>
          <p style={{ color: "#51637c", lineHeight: 1.9 }}>صفحه‌ای که دنبال آن هستید وجود ندارد یا منتقل شده است.</p>
          <p style={{ color: "#51637c", lineHeight: 1.7 }} dir="ltr" lang="en">
            The page you are looking for does not exist or may have moved.
          </p>
          <Link
            href="/fa"
            style={{
              display: "inline-block",
              marginTop: "1.5rem",
              borderRadius: "999px",
              background: "#0e7c7b",
              color: "#fff",
              padding: "0.75rem 1.5rem",
              fontWeight: 600,
              textDecoration: "none",
            }}
          >
            بازگشت به خانه · Back to home
          </Link>
        </main>
      </body>
    </html>
  );
}
