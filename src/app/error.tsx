"use client";
import { unstable_isUnrecognizedActionError } from "next/navigation";
import { useEffect } from "react";

export default function ErrorPage({
  error,
  retry,
}: {
  error: Error;
  retry: () => void;
}) {
  const stale = unstable_isUnrecognizedActionError(error);
  useEffect(() => {
    // Replace the stale document with a GET. Never replay a form submission.
    if (
      stale &&
      window.location.pathname === "/login" &&
      new URLSearchParams(window.location.search).get("updated") !== "1"
    ) {
      window.location.replace("/login?updated=1");
    }
  }, [stale]);

  if (stale) {
    return (
      <main className="standalone">
        <h1>The app was updated.</h1>
        <p>Reload the page and check your changes before submitting again.</p>
        <button
          className="button primary"
          onClick={() => window.location.reload()}
        >
          Reload page
        </button>
      </main>
    );
  }
  return (
    <main className="standalone">
      <h1>Something didn’t load.</h1>
      <p>
        Please reload the page and check whether your latest change was saved.
      </p>
      <button className="button primary" onClick={retry}>
        Try again
      </button>
    </main>
  );
}
