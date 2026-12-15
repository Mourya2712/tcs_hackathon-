import { spawn } from "node:child_process";
import path from "node:path";

export interface PythonBridgeResponse<T = unknown> {
  ok: boolean;
  error?: string;
  [key: string]: unknown;
  result?: T;
}

export function runPythonEngine<T = unknown>(
  payload: Record<string, unknown>,
  timeoutMs = 15000
): Promise<PythonBridgeResponse<T>> {
  return new Promise((resolve, reject) => {
    const child = spawn("python3", ["-m", "backend.cli"], {
      cwd: process.cwd(),
      env: { ...process.env, PYTHONPATH: process.cwd() },
      stdio: ["pipe", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill("SIGKILL");
        reject(new Error("Python risk engine timed out."));
      }
    }, timeoutMs);

    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf-8");
    });

    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf-8");
    });

    child.on("error", (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(new Error(`Failed to invoke Python risk engine: ${err.message}`));
      }
    });

    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);

      if (code !== 0 && !stdout.trim()) {
        reject(
          new Error(
            `Python risk engine exited with code ${code}${stderr ? `: ${stderr.trim()}` : ""}`
          )
        );
        return;
      }

      try {
        const parsed = JSON.parse(stdout) as PythonBridgeResponse<T>;
        resolve(parsed);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        reject(
          new Error(
            `Invalid JSON from Python engine (${path.basename("backend/cli.py")}): ${msg}. ${stderr.trim()}`
          )
        );
      }
    });

    child.stdin.write(JSON.stringify(payload));
    child.stdin.end();
  });
}
