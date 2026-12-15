import { useRef, useState, type ChangeEvent } from "react";
import { Upload, X } from "lucide-react";

interface CsvUploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmitCsv: (csvText: string, sourceName: string) => void;
  isBusy: boolean;
}

const PARTIAL_SAMPLE_CSV = `timestamp,machine_id,machine_temperature,machine_vibration,production_output,defect_count
2026-12-14T08:00:00,M-301,79.2,2.8,110,2
2026-12-14T09:00:00,M-301,84.6,3.6,220,4
2026-12-14T10:00:00,M-301,89.4,4.9,320,14`;

const INVALID_SAMPLE_CSV = `timestamp,machine_id,machine_temperature,production_output,defect_count
not-a-timestamp,M-999,too_hot,100,145
2026-12-14T09:00:00,M-999,-120,50,1`;

export function CsvUploadModal({
  isOpen,
  onClose,
  onSubmitCsv,
  isBusy,
}: CsvUploadModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [csvText, setCsvText] = useState("");
  const [fileName, setFileName] = useState("custom_operations.csv");

  if (!isOpen) return null;

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setFileName(file.name);
    setCsvText(text);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="csv-upload-title"
    >
      <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-lg shadow-lg overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div>
            <h2 id="csv-upload-title" className="text-base font-semibold text-slate-900">
              Upload Manufacturing Operational CSV
            </h2>
            <p className="text-xs text-slate-500">
              Missing fields stay unmeasured and mark affected risk categories as unavailable.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close upload dialog"
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 p-4 border border-dashed border-slate-300 rounded-md bg-slate-50">
            <div className="space-y-0.5">
              <div className="text-xs font-medium text-slate-900">
                Select a CSV file from disk
              </div>
              <div className="text-xs text-slate-500">
                Supports: timestamp, machine_id, machine_temperature, machine_vibration, production_output, planned_output, defect_count, available/required material &amp; workers, production_order_id, order_deadline.
              </div>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,text/csv"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-900 bg-white border border-slate-200 rounded-md hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
            >
              <Upload className="w-3.5 h-3.5" />
              Choose CSV File
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-slate-600 font-medium">
              Or paste / edit CSV content ({fileName}):
            </span>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setFileName("partial_telemetry_only.csv");
                  setCsvText(PARTIAL_SAMPLE_CSV);
                }}
                className="text-slate-700 underline underline-offset-2 hover:text-slate-900"
              >
                Load Partial Columns Example
              </button>
              <button
                type="button"
                onClick={() => {
                  setFileName("invalid_rows_test.csv");
                  setCsvText(INVALID_SAMPLE_CSV);
                }}
                className="text-red-700 underline underline-offset-2 hover:text-red-900"
              >
                Load Invalid Data Example
              </button>
            </div>
          </div>

          <textarea
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            rows={8}
            placeholder="timestamp,machine_id,machine_temperature,machine_vibration,..."
            className="w-full p-3 text-xs font-mono border border-slate-200 rounded-md bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900"
          />
        </div>

        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-slate-200 bg-slate-50">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-100 transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => {
              onSubmitCsv(csvText, fileName);
              onClose();
            }}
            className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 transition-colors disabled:opacity-50"
          >
            {isBusy ? "Validating..." : "Validate & Run Risk Engine"}
          </button>
        </div>
      </div>
    </div>
  );
}
