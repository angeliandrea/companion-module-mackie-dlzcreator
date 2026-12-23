/** How long a peak stays visible, so that short sounds do not make a button flicker. */
const PEAK_HOLD_MS = 500
/** Meter bytes run from 0 to 254 over a linear dB scale. */
const METER_DB_PER_STEP = 80 / 254
const METER_TOP_DB = 0
export const METER_FLOOR_DB = -80

export type MeterTap = 'pre' | 'post'

const METER_GROUPS: Record<string, { group: string; stereo: boolean }> = {
	i: { group: 'in', stereo: false },
	p: { group: 'pl', stereo: true },
	s: { group: 'smp', stereo: true },
	m: { group: 'm', stereo: true },
	v: { group: 'v', stereo: true },
}

export function meterByteToDb(value: number): number {
	return value <= 0 ? METER_FLOOR_DB : Math.max(METER_FLOOR_DB, METER_TOP_DB - (254 - value) * METER_DB_PER_STEP)
}

/** True for channels the mixer sends levels for: aux and FX buses have none. */
export function hasMeter(prefix: string): boolean {
	return prefix.split('.')[0] in METER_GROUPS
}

/** Keeps the latest levels from the VU messages, about 14 per second, with a short peak hold. */
export class DlzMeters {
	private readonly levels = new Map<string, { db: number; at: number }>()

	update(data: unknown, now = Date.now()): void {
		if (typeof data !== 'object' || data === null) return
		for (const [key, value] of Object.entries(data)) {
			if (typeof value !== 'string' || !/^(in|pl|smp|m|v)\.(pre|post)$/.test(key)) continue
			for (const [index, byte] of Buffer.from(value, 'base64').entries()) {
				const id = `${key}.${index}`
				const db = meterByteToDb(byte)
				const held = this.levels.get(id)
				if (!held || db >= held.db || now - held.at > PEAK_HOLD_MS) this.levels.set(id, { db, at: now })
			}
		}
	}

	/** Level of a channel in dB, the louder side when stereo. Undefined when the mixer has not reported it. */
	getDb(prefix: string, tap: MeterTap): number | undefined {
		const [type, number] = prefix.split('.')
		const meter = METER_GROUPS[type]
		if (!meter) return undefined
		const channel = Number(number) || 0
		const indexes = meter.stereo ? [channel * 2, channel * 2 + 1] : [channel]
		const levels = indexes.flatMap((index) => this.levels.get(`${meter.group}.${tap}.${index}`)?.db ?? [])
		return levels.length ? Math.max(...levels) : undefined
	}

	clear(): void {
		this.levels.clear()
	}
}
