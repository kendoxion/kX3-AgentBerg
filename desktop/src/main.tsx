import React from "react";
import ReactDOM from "react-dom/client";
import "./index.css";
import { App } from "./App";

class RootErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div
          style={{
            height: "100vh",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: 12,
            padding: 24,
            background: "#0b0b0e",
            color: "#f4f4f5",
            fontFamily: "monospace",
          }}
        >
          <div style={{ fontSize: 15, fontWeight: 700, color: "#fda4af" }}>
            InvokerKX3 Renderer Error
          </div>
          <pre
            style={{
              maxWidth: 720,
              whiteSpace: "pre-wrap",
              background: "rgba(255,255,255,0.06)",
              padding: 12,
              borderRadius: 10,
              fontSize: 12,
            }}
          >
            {this.state.error.message}
          </pre>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{
              padding: "6px 14px",
              borderRadius: 8,
              border: "1px solid rgba(255,255,255,0.2)",
              background: "rgba(255,255,255,0.1)",
              color: "#fff",
              cursor: "pointer",
            }}
          >
            Reload Window
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <RootErrorBoundary>
      <App />
    </RootErrorBoundary>
  </React.StrictMode>,
);
