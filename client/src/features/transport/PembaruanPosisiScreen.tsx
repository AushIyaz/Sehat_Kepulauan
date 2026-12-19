import { useCallback, useEffect, useState, type FormEvent } from "react";
import { MapPin, RefreshCw } from "lucide-react";
import {
  TRANSPORT_STATUSES,
  WEATHER_CODES,
  type TransportAssignmentSummary,
  type TransportStatus,
  type TransportUpdateSummary,
  type WeatherCode,
} from "@sehatkepulauan/shared";
import { authClient, secureRandomId } from "../../lib/api";
import { enqueueMutation, readCachedReferrals } from "../../lib/sync-engine";
import { refreshQueueCounts } from "../../lib/network.store";
import { pesanGalat } from "../../lib/pesan";
import { Card, EmptyState, ErrorAlert } from "../../components/ui";
import {
  TRANSPORT_STATUS_LABEL,
  WEATHER_LABEL,
} from "../../lib/referralLabels";

const INPUT =
  "mt-1 block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm";

/** F12: pembaruan posisi/ETA/cuaca manual, tetap bisa offline. */
export function PembaruanPosisiScreen() {
  const [assignments, setAssignments] = useState<TransportAssignmentSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [referralId, setReferralId] = useState("");
  const [status, setStatus] = useState<TransportStatus>("MENUJU_RS");
  const [weather, setWeather] = useState<WeatherCode>("NORMAL");
  const [eta, setEta] = useState("");
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [vehicle, setVehicle] = useState("");
  const [note, setNote] = useState("");

  const load = useCallback(async () => {
    setError(null);
    try {
      if (!navigator.onLine) throw new TypeError("offline");
      const page = await authClient.requestPage<TransportAssignmentSummary>(
        "/transport/assignments?limit=50",
      );
      setAssignments(page.data);
    } catch (err) {
      if (err instanceof TypeError || !navigator.onLine) {
        const cached = await readCachedReferrals<Record<string, unknown>>().catch(
          () => [],
        );
        setAssignments(
          cached
            .filter((row) =>
              ["CONFIRMED", "IN_TRANSIT"].includes(String(row.status)),
            )
            .map((row) => ({
              id: String(row.id),
              referral_id: String(row.id),
              referral_code: String(row.referral_code ?? row.id),
              status: row.status as TransportAssignmentSummary["status"],
              from_facility_code: String(row.from_facility_code ?? "?"),
              to_facility_code: String(row.to_facility_code ?? "?"),
              weather_code: (row.weather_code ?? "NORMAL") as WeatherCode,
              scheduled_at: null,
            })),
        );
      } else {
        setError(pesanGalat(err));
      }
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!referralId) {
      setError("Pilih rujukan terlebih dahulu.");
      return;
    }
    const payload = {
      client_mutation_id: secureRandomId(),
      referral_id: referralId,
      status,
      weather_code: weather,
      ...(vehicle.trim() ? { vehicle_code: vehicle.trim() } : {}),
      ...(eta ? { eta_at: new Date(eta).toISOString() } : {}),
      ...(latitude ? { latitude: Number(latitude) } : {}),
      ...(longitude ? { longitude: Number(longitude) } : {}),
      ...(note.trim() ? { note: note.trim() } : {}),
      decision_at_device: new Date().toISOString(),
    };
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      if (!navigator.onLine) throw new TypeError("offline");
      const res = await authClient.request<TransportUpdateSummary>(
        "/transport/updates",
        { method: "POST", body: payload },
      );
      setMessage(
        `Pembaruan tersimpan (${
          res.delay_category === "WEATHER"
            ? "keterlambatan cuaca"
            : res.delay_category === "OPERATIONAL"
              ? "keterlambatan operasional"
              : "tepat waktu"
        }).`,
      );
    } catch (err) {
      if (err instanceof TypeError || !navigator.onLine) {
        await enqueueMutation({
          entityType: "TRANSPORT_UPDATE",
          entityId: referralId,
          operation: "CREATE",
          payload,
          decisionAtDevice: payload.decision_at_device,
        });
        await refreshQueueCounts();
        setMessage("Tersimpan lokal — menunggu jaringan.");
      } else {
        setError(pesanGalat(err));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card
      title="Pembaruan Posisi"
      description="Status armada, posisi, ETA, dan cuaca laut (BR-07)."
      action={
        <button
          type="button"
          onClick={() => void load()}
          className="flex min-h-11 items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-600 hover:bg-slate-50"
        >
          <RefreshCw aria-hidden size={16} />
          Muat ulang
        </button>
      }
    >
      <ErrorAlert message={error} />
      {message ? (
        <p className="mt-2 rounded-lg bg-teal-50 px-3 py-2 text-sm text-teal-800">
          {message}
        </p>
      ) : null}

      <form className="mt-3 space-y-3" onSubmit={onSubmit}>
        <label className="block text-sm font-medium text-slate-700">
          Rujukan tugas
          <select
            data-testid="transport-referral"
            className={INPUT}
            value={referralId}
            onChange={(e) => setReferralId(e.target.value)}
          >
            <option value="">Pilih rujukan…</option>
            {assignments.map((row) => (
              <option key={row.referral_id} value={row.referral_id}>
                {row.referral_code} · {row.from_facility_code} →{" "}
                {row.to_facility_code}
              </option>
            ))}
          </select>
        </label>
        {assignments.length === 0 ? (
          <EmptyState message="Belum ada tugas CONFIRMED/IN_TRANSIT." />
        ) : null}

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-medium text-slate-700">
            Status armada
            <select
              className={INPUT}
              value={status}
              onChange={(e) => setStatus(e.target.value as TransportStatus)}
            >
              {TRANSPORT_STATUSES.map((code) => (
                <option key={code} value={code}>
                  {TRANSPORT_STATUS_LABEL[code]}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm font-medium text-slate-700">
            Cuaca laut
            <select
              data-testid="transport-weather"
              className={INPUT}
              value={weather}
              onChange={(e) => setWeather(e.target.value as WeatherCode)}
            >
              {WEATHER_CODES.map((code) => (
                <option key={code} value={code}>
                  {WEATHER_LABEL[code]}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm font-medium text-slate-700">
            ETA
            <input
              type="datetime-local"
              className={INPUT}
              value={eta}
              onChange={(e) => setEta(e.target.value)}
            />
          </label>
          <label className="text-sm font-medium text-slate-700">
            Kode armada
            <input
              className={INPUT}
              value={vehicle}
              onChange={(e) => setVehicle(e.target.value)}
              placeholder="cth. KM-Sehat-01"
            />
          </label>
          <label className="text-sm font-medium text-slate-700">
            Latitude
            <input
              className={INPUT}
              inputMode="decimal"
              value={latitude}
              onChange={(e) => setLatitude(e.target.value)}
            />
          </label>
          <label className="text-sm font-medium text-slate-700">
            Longitude
            <input
              className={INPUT}
              inputMode="decimal"
              value={longitude}
              onChange={(e) => setLongitude(e.target.value)}
            />
          </label>
        </div>
        <label className="block text-sm font-medium text-slate-700">
          Catatan
          <textarea
            className={`${INPUT} min-h-20`}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>

        <button
          type="submit"
          disabled={busy}
          className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2 font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
        >
          <MapPin aria-hidden size={18} />
          {busy ? "Menyimpan…" : "Kirim Pembaruan"}
        </button>
      </form>
    </Card>
  );
}
