import type { CompanionVariableDefinitions, CompanionVariableValues } from '@companion-module/base'
import type { DlzState } from './state.js'
import {
	ModelType,
	MODEL_CONFIGS,
	RecState,
	PlayerState,
	BtStatus,
	getAvailableChannels,
	getAuxSendChannels,
	ChannelType,
	COLOR_LABELS,
	AUX_MIX_MODE_LABELS,
	STORAGE_STATUS_LABELS,
	AUTOMIX_PRIORITY_LABELS,
	NDI_OUTPUT_LABELS,
	TIMER_STATE_LABELS,
	PLAYER_SOURCES,
	UsbOutputMode,
} from './constants.js'
import { formatDb, formatTime } from './utils.js'

/**
 * Build all variable definitions for the current model.
 */
export function GetVariableDefinitions(model: ModelType): CompanionVariableDefinitions {
	const cfg = MODEL_CONFIGS[model]
	const vars: { variableId: string; name: string }[] = []

	// ── Per-channel variables ─────────────────────────────────────────
	const channels = getAvailableChannels(model)
	for (const ch of channels) {
		const p = ch.prefix.replace(/\./g, '_').replace(/_$/, '')
		const label = ch.label

		vars.push({ variableId: `${p}_name`, name: `${label}: Name` })
		vars.push({ variableId: `${p}_fader_db`, name: `${label}: Fader (dB)` })
		vars.push({ variableId: `${p}_mute`, name: `${label}: Mute` })
		vars.push({ variableId: `${p}_solo`, name: `${label}: Solo` })
		vars.push({ variableId: `${p}_color`, name: `${label}: Color` })
		vars.push({ variableId: `${p}_proc_bypass`, name: `${label}: Processing Bypass` })
		vars.push({ variableId: `${p}_pan`, name: `${label}: Pan (0-100)` })
		vars.push({ variableId: `${p}_mixminus`, name: `${label}: Mix-Minus` })

		if (ch.type === ChannelType.Input) {
			vars.push({ variableId: `${p}_gain_db`, name: `${label}: Gain (dB)` })
			vars.push({ variableId: `${p}_phantom`, name: `${label}: Phantom (48V)` })
			vars.push({ variableId: `${p}_automix`, name: `${label}: AutoMix` })
			vars.push({ variableId: `${p}_automix_priority`, name: `${label}: AutoMix Priority` })
			vars.push({ variableId: `${p}_autogain`, name: `${label}: Auto Gain Running` })
		}
	}

	// ── Aux sends and aux mix mode ────────────────────────────────────
	for (let aux = 0; aux < cfg.aux; aux++) {
		vars.push({ variableId: `a_${aux}_mix_mode`, name: `Aux ${aux + 1}: Mix Mode` })
		for (const ch of getAuxSendChannels(model)) {
			const id = `${ch.prefix.replace(/\./g, '_')}aux_${aux}`
			const label = `${ch.label} to Aux ${aux + 1}`
			vars.push({ variableId: `${id}_db`, name: `${label}: Custom Level (dB)` })
			vars.push({ variableId: `${id}_offset_db`, name: `${label}: Fast Mix Offset (dB)` })
			vars.push({ variableId: `${id}_mute`, name: `${label}: Mute` })
		}
	}

	// ── Player sources and USB output ─────────────────────────────────
	for (const player of PLAYER_SOURCES[model]) {
		const id = player.prefix.replace(/\./g, '_')
		vars.push({ variableId: `${id}source`, name: `Ch ${player.channels}: Source` })
	}
	vars.push({ variableId: 'usb_output', name: 'USB Audio: Output to Computer' })
	vars.push({ variableId: 'usb_track_tap', name: 'USB Audio: Multitrack Signal (Pre-Fader/Post-Fader)' })

	// ── Global variables ──────────────────────────────────────────────
	vars.push({ variableId: 'model', name: 'Detected Model' })
	vars.push({ variableId: 'connection_ready', name: 'Connection: Synchronized' })
	vars.push({ variableId: 'pending_writes', name: 'Connection: Writes Awaiting Readback' })
	for (const [variableId, name] of Object.entries({
		last_sync: 'Connection: Last State Readback (ISO Time)',
		last_command: 'Command: Last Command',
		command_status: 'Command: Delivery / Response Status',
		command_result: 'Command: Last Response (JSON, Maximum 32000 Characters)',
		command_error: 'Command: Last Error',
		snapshot_list: 'Snapshots: Last List Response (JSON)',
		preset_list: 'Presets: Last List Response (JSON)',
		media_directory: 'Media: Last Directory Response (JSON)',
		ndi_sources: 'NDI: Last Source List (JSON)',
	}))
		vars.push({ variableId, name })
	vars.push({ variableId: 'automix_global', name: 'AutoMix: Global' })
	vars.push({ variableId: 'ndi_output', name: 'NDI: Output' })
	vars.push({ variableId: 'ndi_source', name: 'NDI: Input Source' })
	vars.push({ variableId: 'timer_state', name: 'Timer: State' })
	vars.push({ variableId: 'timer_time', name: 'Timer: Time' })
	vars.push({ variableId: 'screen_lock', name: 'Mixer: Screen Lock' })
	vars.push({ variableId: 'auto_ducking', name: 'Auto-Ducking' })
	vars.push({ variableId: 'censor_bleep', name: 'Censor Bleep' })

	// ── Recording ─────────────────────────────────────────────────────
	vars.push({ variableId: 'rec_state', name: 'Recording: State' })
	vars.push({ variableId: 'rec_state_text', name: 'Recording: State (Text)' })
	vars.push({ variableId: 'rec_time', name: 'Recording: Time' })
	vars.push({ variableId: 'rec_file', name: 'Recording: Filename' })
	vars.push({ variableId: 'rec_multitrack', name: 'Recording: Multitrack' })
	vars.push({ variableId: 'rec_destination', name: 'Recording: Destination (USB/microSD)' })
	vars.push({ variableId: 'rec_medium', name: 'Recording: Destination Status' })
	vars.push({ variableId: 'rec_available', name: 'Recording: Free Space on Destination' })

	// ── Media Player ──────────────────────────────────────────────────
	vars.push({ variableId: 'player_state', name: 'Player: State' })
	vars.push({ variableId: 'player_state_text', name: 'Player: State (Text)' })
	vars.push({ variableId: 'player_name', name: 'Player: Track Name' })
	vars.push({ variableId: 'player_pos', name: 'Player: Position' })
	vars.push({ variableId: 'player_length', name: 'Player: Length' })
	vars.push({ variableId: 'player_remaining', name: 'Player: Remaining' })

	// ── Bluetooth ─────────────────────────────────────────────────────
	vars.push({ variableId: 'bt_status', name: 'Bluetooth: Status' })
	vars.push({ variableId: 'bt_status_text', name: 'Bluetooth: Status (Text)' })
	vars.push({ variableId: 'bt_paired_name', name: 'Bluetooth: Paired Device' })

	// ── USB / SD ──────────────────────────────────────────────────────
	vars.push({ variableId: 'usb_status', name: 'USB: Status' })
	vars.push({ variableId: 'sd_status', name: 'SD: Status' })
	vars.push({ variableId: 'usb_time_left', name: 'USB: Time Left' })
	vars.push({ variableId: 'sd_time_left', name: 'SD: Time Left' })

	// ── System ────────────────────────────────────────────────────────
	vars.push({ variableId: 'ip', name: 'Device IP' })
	vars.push({ variableId: 'version', name: 'Firmware Version' })
	vars.push({ variableId: 'snapshot', name: 'Current Snapshot' })
	vars.push({ variableId: 'bank', name: 'Sample: Current Bank' })

	// ── Sample Pads (current bank) ────────────────────────────────────
	for (let i = 0; i < cfg.sample; i++) {
		vars.push({ variableId: `pad_${i}_name`, name: `Pad ${i + 1}: Name` })
		vars.push({ variableId: `pad_${i}_active`, name: `Pad ${i + 1}: Active` })
	}

	// ── FX Buses ──────────────────────────────────────────────────────
	for (let i = 0; i < cfg.fx; i++) {
		vars.push({ variableId: `fx_${i}_type`, name: `FX ${i + 1}: Type` })
		vars.push({ variableId: `fx_${i}_bypass`, name: `FX ${i + 1}: Bypass` })
	}

	// ── Fade control ──────────────────────────────────────────────────
	vars.push({ variableId: 'fade_enabled', name: 'Fade Control: Enabled' })

	return Object.fromEntries(vars.map(({ variableId, name }) => [variableId, { name }]))
}

// ── State text look-ups ───────────────────────────────────────────────

const REC_STATE_TEXT: Record<number, string> = {
	[RecState.READY]: 'Ready',
	[RecState.ACTIVE]: 'Recording',
	[RecState.PAUSED]: 'Paused',
	[RecState.SAVING]: 'Saving',
	[RecState.SAVED]: 'Saved',
	[RecState.FULL]: 'Full',
}

const PLAYER_STATE_TEXT: Record<number, string> = {
	[PlayerState.CLOSED]: 'Closed',
	[PlayerState.ERROR]: 'Error',
	[PlayerState.STOP]: 'Stopped',
	[PlayerState.PLAY]: 'Playing',
	[PlayerState.LOOP]: 'Looping',
	[PlayerState.PAUSE]: 'Paused',
}

const BT_STATUS_TEXT: Record<number, string> = {
	[BtStatus.DISABLED]: 'Disabled',
	[BtStatus.UNPAIRED]: 'Unpaired',
	[BtStatus.PAIRED]: 'Paired',
	[BtStatus.CONNECTED]: 'Connected',
}

const FX_TYPE_TEXT: Record<number, string> = {
	0: 'Reverb',
	1: 'Delay',
	2: 'Telephone',
	3: 'Voice FX',
}

/**
 * Compute all variable values from current state.
 */
export function GetVariableValues(state: DlzState): CompanionVariableValues {
	const label = (labels: string[], key: string): string => {
		const value = state.get(key)
		return (value !== undefined && labels[Number(value)]) || 'Unknown'
	}
	const model = state.model
	const cfg = MODEL_CONFIGS[model]
	const values: CompanionVariableValues = {}

	// ── Per-channel variables ─────────────────────────────────────────
	const channels = getAvailableChannels(model)
	for (const ch of channels) {
		const p = ch.prefix.replace(/\./g, '_').replace(/_$/, '')

		values[`${p}_name`] = state.getString(ch.prefix + 'name', '') || ch.label
		// State stores dB directly (wire format)
		values[`${p}_fader_db`] = formatDb(state.getNumber(ch.prefix + 'mix', -200))
		values[`${p}_mute`] = state.getBool(ch.prefix + 'mute') ? 'ON' : 'OFF'
		values[`${p}_solo`] = state.getBool(ch.prefix + 'solo') ? 'ON' : 'OFF'
		const ci = state.getNumber(ch.prefix + 'color', 0)
		values[`${p}_color`] = ci === 0 ? 'Default' : (COLOR_LABELS[ci - 1] ?? String(ci))
		values[`${p}_proc_bypass`] = state.getBool(ch.prefix + 'procBypass') ? 'ON' : 'OFF'
		values[`${p}_pan`] = Math.round(state.getNumber(ch.prefix + 'pan', 0.5) * 100)
		values[`${p}_mixminus`] = state.getBool(ch.prefix + 'mixminus') ? 'ON' : 'OFF'

		if (ch.type === ChannelType.Input) {
			// State stores gain in dB directly (wire format, 0-80)
			values[`${p}_gain_db`] = formatDb(state.getNumber(ch.prefix + 'gain', 0))
			values[`${p}_phantom`] = state.getBool(ch.prefix + 'phantom') ? 'ON' : 'OFF'
			values[`${p}_automix`] = state.getBool(ch.prefix + 'amix') ? 'ON' : 'OFF'
			values[`${p}_automix_priority`] = label(AUTOMIX_PRIORITY_LABELS, `${ch.prefix}amixweight`)
			values[`${p}_autogain`] = state.getBool(ch.prefix + 'autogain') ? 'ON' : 'OFF'
		}
	}

	// ── Aux sends and aux mix mode ────────────────────────────────────
	for (let aux = 0; aux < cfg.aux; aux++) {
		const mode = state.get(`a.${aux}.auxMixMode`)
		values[`a_${aux}_mix_mode`] = AUX_MIX_MODE_LABELS[Number(mode)] ?? 'Unknown'
		for (const ch of getAuxSendChannels(model)) {
			const id = `${ch.prefix.replace(/\./g, '_')}aux_${aux}`
			const key = `${ch.prefix}aux.${aux}.`
			values[`${id}_db`] = formatDb(state.getNumber(key + 'value', -200))
			values[`${id}_offset_db`] = formatDb(state.getNumber(key + 'value2', 0))
			values[`${id}_mute`] = state.getBool(key + 'mute') ? 'ON' : 'OFF'
		}
	}

	// ── Player sources and USB output ─────────────────────────────────
	for (const player of PLAYER_SOURCES[model]) {
		const source = state.get(player.prefix + 'src')
		values[`${player.prefix.replace(/\./g, '_')}source`] = player.sources[Number(source)] ?? 'Unknown'
	}
	const usbOutput = state.get('settings.rec.toComputer')
	values['usb_output'] =
		usbOutput === undefined
			? 'Unknown'
			: Number(usbOutput) === Number(UsbOutputMode.MULTITRACK)
				? 'Multitrack'
				: 'Stereo'
	const postFader = state.get('settings.rec.postFader')
	values['usb_track_tap'] = postFader === undefined ? 'Unknown' : Number(postFader) ? 'Post-Fader' : 'Pre-Fader'

	// ── Global ────────────────────────────────────────────────────────
	values['model'] = model
	values['automix_global'] = state.getBool('amix') ? 'ON' : 'OFF'
	values['auto_ducking'] = state.getBool('autoDucking') ? 'ON' : 'OFF'
	values['censor_bleep'] = state.getBool('censorBleep') ? 'ON' : 'OFF'

	// ── Recording ─────────────────────────────────────────────────────
	const recState = state.getNumber('recState', 0)
	values['rec_state'] = recState
	values['rec_state_text'] = REC_STATE_TEXT[recState] ?? 'Unknown'
	values['rec_time'] = formatTime(state.getNumber('recTime', 0))
	values['rec_file'] = state.getString('recFile', '')
	values['rec_multitrack'] = state.getBool('settings.rec.mtk') ? 'ON' : 'OFF'
	const toUsb = state.get('settings.rec.toUSB')
	const medium = Number(toUsb) ? 'usb' : 'sd'
	const free = state.get(`${medium}Available`)
	values['ndi_output'] = label(NDI_OUTPUT_LABELS, 'settings.ndi.mode')
	values['ndi_source'] = state.getString('settings.ndi.source', '') || 'None'
	values['timer_state'] = label(TIMER_STATE_LABELS, 'timerState')
	values['timer_time'] = formatTime(state.getNumber('timerTime', 0))
	const lock = state.get('lock')
	values['screen_lock'] = lock === undefined ? 'Unknown' : lock ? 'LOCKED' : 'UNLOCKED'
	values['rec_destination'] = toUsb === undefined ? 'Unknown' : medium === 'usb' ? 'USB' : 'microSD'
	values['rec_medium'] = (toUsb !== undefined && STORAGE_STATUS_LABELS[Number(state.get(medium))]) || 'Unknown'
	values['rec_available'] = typeof free === 'number' ? `${free.toFixed(1)} GB` : (free ?? '-')

	// ── Media Player ──────────────────────────────────────────────────
	const playerState = state.getNumber('player.state', 0)
	values['player_state'] = playerState
	values['player_state_text'] = PLAYER_STATE_TEXT[playerState] ?? 'Unknown'
	values['player_name'] = state.getString('player.name', '')
	values['player_pos'] = formatTime(state.getNumber('player.pos', 0))
	values['player_length'] = formatTime(state.getNumber('player.length', 0))
	const remaining = Math.max(0, state.getNumber('player.length', 0) - state.getNumber('player.pos', 0))
	values['player_remaining'] = formatTime(remaining)

	// ── Bluetooth ─────────────────────────────────────────────────────
	const btStatus = state.getNumber('btStatus', 0)
	values['bt_status'] = btStatus
	values['bt_status_text'] = BT_STATUS_TEXT[btStatus] ?? 'Unknown'
	values['bt_paired_name'] = state.getString('btPairedName', '')

	// ── USB / SD ──────────────────────────────────────────────────────
	values['usb_status'] = state.getNumber('usb', 0)
	values['sd_status'] = state.getNumber('sd', 0)
	values['usb_time_left'] = formatTime(state.getNumber('usbTimeLeft', 0))
	values['sd_time_left'] = formatTime(state.getNumber('sdTimeLeft', 0))

	// ── System ────────────────────────────────────────────────────────
	values['ip'] = state.getString('ip', '')
	values['version'] = state.getString('version', '')
	values['snapshot'] = state.getString('snapshot', '')
	values['bank'] = state.getNumber('bank', 0) + 1

	// ── Sample Pads ───────────────────────────────────────────────────
	const bank = state.getNumber('bank', 0)
	for (let i = 0; i < cfg.sample; i++) {
		values[`pad_${i}_name`] = state.getString(`B.${bank}.${i}.name`, `Pad ${i + 1}`)
		values[`pad_${i}_active`] = state.getBool(`B.${bank}.${i}.active`) ? 'ON' : 'OFF'
	}

	// ── FX Buses ──────────────────────────────────────────────────────
	for (let i = 0; i < cfg.fx; i++) {
		values[`fx_${i}_type`] = FX_TYPE_TEXT[state.getNumber(`f.${i}.fxtype`, 0)] ?? 'Unknown'
		values[`fx_${i}_bypass`] = state.getBool(`f.${i}.bypass`) ? 'ON' : 'OFF'
	}

	// ── Fade control ──────────────────────────────────────────────────
	values['fade_enabled'] = state.getBool('ctrl.fade.enable') ? 'ON' : 'OFF'

	return values
}
