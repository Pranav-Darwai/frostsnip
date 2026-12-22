import { SnapshortEditor } from "@snapshort/editor";
import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "@snapshort/editor/styles.css";
import { loadCapture } from "./captureStore";

function EditorApp() {
  const [image, setImage] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    void loadCapture()
      .then(setImage)
      .catch((err) => console.error("[frostsnip] could not load capture", err))
      .finally(() => setLoaded(true));
  }, []);

  if (!image) {
    return (
      <div className="ss-empty" style={{ minHeight: "100vh", display: "grid", placeItems: "center" }}>
        {loaded ? "No capture found. Use the extension icon or Alt+Shift+F." : "Loading capture…"}
      </div>
    );
  }

  return (
    <SnapshortEditor
      imageDataUrl={image}
      mode="lite"
      autoLocate
      onClose={() => window.close()}
    />
  );
}

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <EditorApp />
  </React.StrictMode>,
);
