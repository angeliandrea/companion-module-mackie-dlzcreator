import assert from 'node:assert/strict'
import { test } from 'node:test'
import DlzCreatorInstance, { UpgradeScripts } from '../dist/main.js'
import { GetActions } from '../dist/actions.js'
import { GetFeedbacks } from '../dist/feedbacks.js'
import { GetPresets } from '../dist/presets.js'
import { GetVariableDefinitions, GetVariableValues } from '../dist/variables.js'
import { DlzMeters, meterByteToDb } from '../dist/meters.js'
import { DlzState } from '../dist/state.js'
import { ModelType } from '../dist/constants.js'

const bytes = (...values) => Buffer.from(values).toString('base64')

function fixture(data = {}, model = 'dlz-creator') {
	const state = new DlzState({ log() {} })
	state.setModelOverride(model)
	state.update({ cmd: 'INIT', data })
	state.setAvailable(true)
	return { state, feedback: (id, options) => GetFeedbacks(state)[id].callback({ options }, {}) }
}

test('meters decode mono and stereo channels, hold short peaks and ignore malformed data', () => {
	const meters = new DlzMeters()
	assert.equal(meterByteToDb(0), -80)
	assert.equal(meterByteToDb(127) < meterByteToDb(254), true)
	assert.equal(meters.getDb('i.0.', 'pre'), undefined)
	meters.update({ 'in.pre': bytes(0, 200), 'pl.pre': bytes(0, 0, 10, 180, 0, 0), 'm.post': bytes(90, 0) }, 1000)
	assert.equal(meters.getDb('i.0.', 'pre'), -80)
	assert.equal(meters.getDb('i.1.', 'pre'), meterByteToDb(200))
	assert.equal(meters.getDb('p.1.', 'pre'), meterByteToDb(180))
	assert.equal(meters.getDb('m.', 'post'), meterByteToDb(90))
	assert.equal(meters.getDb('a.0.', 'pre'), undefined)
	meters.update({ 'in.pre': bytes(0, 5) }, 1300)
	assert.equal(meters.getDb('i.1.', 'pre'), meterByteToDb(200))
	meters.update({ 'in.pre': bytes(0, 5) }, 1600)
	assert.equal(meters.getDb('i.1.', 'pre'), meterByteToDb(5))
	for (const bad of [null, 'x', [], { 'in.pre': 5 }, { '__proto__.pre': 'AAAA' }]) meters.update(bad, 1700)
	assert.equal(meters.getDb('i.1.', 'pre'), meterByteToDb(5))
})

test('signal feedback follows tap and threshold and is off without data or after a disconnect', () => {
	const { state, feedback } = fixture()
	const options = { channel: 'i.0.', tap: 'pre', threshold: -50 }
	assert.equal(feedback('signal_present', options), false)
	state.meters.update({ 'in.pre': bytes(200), 'in.post': bytes(0) })
	assert.equal(feedback('signal_present', options), true)
	assert.equal(feedback('signal_present', { ...options, tap: 'post' }), false)
	assert.equal(feedback('signal_present', { ...options, threshold: 0 }), false)
	state.setAvailable(false)
	assert.equal(feedback('signal_present', options), false)
	const ids = GetFeedbacks(state).signal_present.options[0].choices.map((choice) => choice.id)
	assert.ok(ids.includes('i.0.') && ids.includes('m.'))
	assert.ok(!ids.some((id) => /^[af]\./.test(id)))
})

test('recording medium follows the selected destination', () => {
	const { state, feedback } = fixture({ 'settings.rec.toUSB': 0, usb: 1, sd: 0, usbAvailable: '460.2 GB' })
	const read = () => {
		const v = GetVariableValues(state)
		return [v.rec_destination, v.rec_medium, v.rec_available]
	}
	assert.deepEqual(read(), ['microSD', 'Missing', '-'])
	assert.equal(feedback('rec_medium', { status: '1' }), false)
	assert.equal(feedback('rec_medium', { status: '0' }), true)
	state.update({ 'settings.rec.toUSB': 1 })
	assert.deepEqual(read(), ['USB', 'Ready', '460.2 GB'])
	assert.equal(feedback('rec_medium', { status: '1' }), true)
	state.update({ usb: 2, usbAvailable: 12 })
	assert.deepEqual(read(), ['USB', 'Not readable', '12.0 GB'])
	assert.equal(feedback('rec_medium', { status: '2' }), true)
	const empty = fixture()
	assert.deepEqual(GetVariableValues(empty.state).rec_medium, 'Unknown')
	for (const status of ['0', '1', '2']) assert.equal(empty.feedback('rec_medium', { status }), false)
})

test('recording destination and multitrack are locked while recording', async () => {
	const { state } = fixture({ 'settings.rec.toUSB': 0, 'settings.rec.mtk': 0, recState: 1 })
	const sent = []
	const connection = {
		ready: true,
		pendingWrites: 0,
		setState: (key, value) => sent.push([key, value]),
		synchronize: async () => {},
	}
	const actions = GetActions(connection, state, { log() {} })
	const run = async () => {
		for (const id of ['rec_to_usb', 'rec_multitrack']) await actions[id].callback({ options: { value: 'toggle' } }, {})
	}
	await run()
	assert.deepEqual(sent, [])
	state.update({ recState: 0 })
	await run()
	assert.deepEqual(sent, [
		['settings.rec.toUSB', 1],
		['settings.rec.mtk', 1],
	])
})

test('level messages only recheck the signal feedback, at a reduced rate', async () => {
	const checks = []
	let variableUpdates = 0
	const noop = () => {}
	const instance = new DlzCreatorInstance({
		_isInstanceContext: true,
		id: 'test',
		label: 'dlz',
		upgradeScripts: UpgradeScripts,
		sharedUdpSocketHandlers: new Map(),
		updateStatus: noop,
		setActionDefinitions: noop,
		setFeedbackDefinitions: noop,
		setVariableDefinitions: noop,
		setPresetDefinitions: noop,
		checkAllFeedbacks: noop,
		setVariableValues: () => variableUpdates++,
		checkFeedbacks: (ids) => checks.push(ids),
	})
	try {
		await instance.init({ host: '', port: 80, bonjourHost: null, model: 'auto' })
		variableUpdates = 0
		for (let i = 0; i < 20; i++) instance.onStateUpdate({ cmd: 'VU', id: 0, args: {}, data: { 'in.pre': bytes(200) } })
		assert.equal(checks.length, 1)
		assert.deepEqual(checks[0], ['signal_present'])
		assert.equal(variableUpdates, 0)
	} finally {
		await instance.destroy()
	}
})

test('new indicators reference existing variables on both models', () => {
	for (const model of Object.values(ModelType)) {
		const { presets } = GetPresets(model)
		const variables = GetVariableDefinitions(model)
		const added = Object.entries(presets).filter(([id]) => id === 'check_rec_medium' || id.endsWith('signal'))
		assert.equal(added.length, model === ModelType.DlzCreator ? 5 : 3)
		for (const [, preset] of added)
			for (const [, id] of preset.style.text.matchAll(/\$\(mackie-dlzcreator:([^)]+)\)/g)) assert.ok(variables[id], id)
	}
})
