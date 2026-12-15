import "dotenv/config";
import express from "express";
import fs from "node:fs";
import path from "node:path";
import { createServer as createViteServer } from "vite";
import { generateAlertExplanation } from "./server/geminiExplainer.ts";
import { runPythonEngine } from "./server/pythonBridge.ts";

const PORT = Number(process.env.PORT || 3000);

async function startServer() {
  const app = express();

  app.use((req, res, next) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    if (req.method === "OPTIONS") {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use(express.json({ limit: "5mb" }));

  app.get("/api/health", (_req, res) => {
    res.json({
      status: "ok",
      engine: "python-deterministic",
      aiConfigured: Boolean(
        process.env.GEMINI_API_KEY &&
          process.env.GEMINI_API_KEY.trim() !== "" &&
          process.env.GEMINI_API_KEY !== "MY_GEMINI_API_KEY"
      ),
    });
  });

  app.get("/api/scenarios", async (_req, res) => {
    try {
      const response = await runPythonEngine({ action: "list_scenarios" });
      if (!response.ok) {
        res.status(500).json({ error: response.error || "Failed to load scenarios." });
        return;
      }
      res.json({ scenarios: response.scenarios });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      res.status(500).json({ error: message });
    }
  });

  app.post("/api/scenarios/:id/analyze", async (req, res) => {
    try {
      const scenarioId = req.params.id;
      const thresholds = req.body?.thresholds;
      const response = await runPythonEngine({
        action: "analyze_scenario",
        scenario_id: scenarioId,
        thresholds,
      });
      if (!response.ok) {
        res.status(400).json({ error: response.error || "Scenario analysis failed." });
        return;
      }
      res.json({ result: response.result, csv: response.csv });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      res.status(500).json({ error: message });
    }
  });

  app.post("/api/analyze", async (req, res) => {
    try {
      const { csv, thresholds, source_name, is_simulated } = req.body ?? {};
      if (typeof csv !== "string") {
        res.status(400).json({ error: "Request body must contain a 'csv' string." });
        return;
      }
      const response = await runPythonEngine({
        action: "analyze_csv",
        csv,
        thresholds,
        source_name: typeof source_name === "string" ? source_name : "uploaded_csv",
        is_simulated: Boolean(is_simulated),
      });
      if (!response.ok) {
        res.status(400).json({ error: response.error || "Analysis failed." });
        return;
      }
      res.json({ result: response.result });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      res.status(500).json({ error: message });
    }
  });

  app.post("/api/explain", async (req, res) => {
    const body = req.body;
    if (!body || typeof body !== "object" || !body.alert || typeof body.alert !== "object") {
      res.status(400).json({ error: "Request body must include a valid 'alert' object." });
      return;
    }

    const result = await generateAlertExplanation({
      alert: body.alert as Record<string, unknown>,
      relatedAlerts: Array.isArray(body.relatedAlerts) ? body.relatedAlerts : [],
      records: Array.isArray(body.records) ? body.records : [],
      thresholds:
        body.thresholds && typeof body.thresholds === "object"
          ? (body.thresholds as Record<string, unknown>)
          : {},
      scoringMethodology:
        body.scoringMethodology && typeof body.scoringMethodology === "object"
          ? (body.scoringMethodology as Record<string, unknown>)
          : {},
      isSimulated: Boolean(body.isSimulated),
    });

    if (!result.ok) {
      res.status(result.statusCode).json({ ok: false, error: result.error });
      return;
    }

    res.json({ ok: true, explanation: result.explanation });
  });

  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      const indexPath = path.join(distDir, "index.html");
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send("Build artifacts not found. Run npm run build first.");
      }
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`FactoryGuard AI server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Fatal server startup error:", err);
  process.exit(1);
});
