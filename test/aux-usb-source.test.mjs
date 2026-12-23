import assert from 'node:assert/strict'
import { test } from 'node:test'
import { GetActions } from '../dist/actions.js'
import { GetFeedbacks } from '../dist/feedbacks.js'
import { GetPresets } from '../dist/presets.js'
import { GetVariableDefinitions, GetVariableValues } from '../dist/variables.js'
import { DlzState } from '../dist/state.js'
import { ModelType } from '../dist/constants.js'

function fixture(data = {}, model = 'dlz-creator') {
	const sent = []
	const logs = []
	const instance = { log: (...args) => logs.push(args) }
	const state = new DlzState(instance)
	state.setModelOverride(model)
	state.update({ cmd: 'INIT', data })
	state.setAvailable(true)
	const connection = {
		ready: true,
		pendingWrites: 0,
		setState: (key, value) => sent.push({ [key]: value }),
		synchronize: async () => {},
	}
	const actions = GetActions(connection, state, instance)
	const run = (id, options = {}) => actions[id].callback({ options }, {})
	const feedback = (id, options = {}) => GetFeedbacks(state)[id].callback({ options }, {})
	return { sent, logs, state, run, feedback }
}

test('aux mix mode, Fast Mix offset and USB output use native protocol values', async () => {
	const { sent, run } = fixture({ 'settings.rec.toComputer': 0 })
	await run('aux_mix_mode', { aux: '1', mode: '2' })
	await run('aux_send_offset', { channel: 'i.0.', aux: '1', offset: -6 })
	await run('usb_output_mode', { value: '1' })
	await run('usb_output_mode', { value: 'toggle' })
	assert.deepEqual(sent, [
		{ 'a.1.auxMixMode': 2 },
		{ 'i.0.aux.1.value2': -6 },
		{ 'settings.rec.toComputer': 1 },
		{ 'settings.rec.toComputer': 1 },
	])
})

test('relative aux sends follow the current mix mode and stay within the mixer range', async () => {
	const { sent, state, run, logs } = fixture({ 'a.0.auxMixMode': 1, 'i.0.aux.0.value': -10, 'i.0.aux.0.value2': 19 })
	const step = async (delta) => run('aux_send_adjust', { channel: 'i.0.', aux: '0', delta })
	const level = async (value, delta) => {
		state.update({ 'i.0.aux.0.value': value })
		await step(delta)
		return sent.at(-1)['i.0.aux.0.value']
	}
	assert.equal(await level(-10, 1), -9)
	assert.equal(await level(9.5, 3), 10)
	assert.equal(await level(-200, 1), -60)
	assert.equal(await level(-200, -1), -200)
	assert.equal(await level(-60, -1), -200)
	state.update({ 'a.0.auxMixMode': 2 })
	await step(3)
	assert.deepEqual(sent.at(-1), { 'i.0.aux.0.value2': 20 })
	const count = sent.length
	state.update({ 'a.0.auxMixMode': 0 })
	await step(1)
	assert.equal(sent.length, count)
	assert.ok(logs.some(([severity, message]) => severity === 'warn' && message.includes('Standard')))
})

test('channel 7/8 source is reported but can never be changed', async () => {
	const { sent, state, run, feedback } = fixture({ 'p.0.src': 2, 'p.1.src': 0, 'p.2.src': 1 })
	for (const value of [0, 1, 2]) await run('player_source', { source: `p.1.src=${value}` })
	assert.equal(sent.length, 0)
	await run('player_source', { source: 'p.0.src=1' })
	assert.deepEqual(sent, [{ 'p.0.src': 1 }])
	assert.equal(feedback('player_source', { source: 'p.1.src=0' }), true)
	assert.equal(feedback('player_source', { source: 'p.1.src=1' }), false)
	const values = GetVariableValues(state)
	assert.deepEqual([values.p_0_source, values.p_1_source, values.p_2_source], ['USB 3/4', 'Line In 7/8', 'SD'])
})

test('sources match the model and unknown state is never reported as configured', () => {
	const xs = fixture({ 'p.1.src': 1 }, 'dlz-creator-xs')
	assert.equal(GetVariableValues(xs.state).p_1_source, 'Bluetooth')
	const empty = fixture()
	const values = GetVariableValues(empty.state)
	assert.deepEqual([values.usb_output, values.a_0_mix_mode, values.p_0_source], ['Unknown', 'Unknown', 'Unknown'])
	assert.equal(empty.feedback('aux_mix_mode', { aux: '0', mode: '0' }), false)
	assert.equal(empty.feedback('player_source', { source: 'p.0.src=0' }), false)
	assert.equal(empty.feedback('usb_output_multitrack'), false)
})

test('every variable value has a definition, aux sends included', () => {
	for (const model of ['dlz-creator', 'dlz-creator-xs']) {
		const { state } = fixture({ 'a.0.auxMixMode': 1, 'i.0.aux.0.value': -12, 'i.0.aux.0.mute': 1 }, model)
		const definitions = GetVariableDefinitions(state.model)
		const values = GetVariableValues(state)
		for (const id of Object.keys(values)) assert.ok(id in definitions, id)
		assert.deepEqual([values.a_0_mix_mode, values.i_0_aux_0_db, values.i_0_aux_0_mute], ['Custom', '-12.0 dB', 'ON'])
	}
})

test('mute presets are gray unless muted, setup checks have no actions, all ids exist', () => {
	for (const model of Object.values(ModelType)) {
		const { state } = fixture({}, model === ModelType.DlzCreator ? 'dlz-creator' : 'dlz-creator-xs')
		const { presets } = GetPresets(model)
		const feedbacks = GetFeedbacks(state)
		for (const [id, preset] of Object.entries(presets)) {
			if (id.endsWith('_mute'))
				assert.deepEqual(
					preset.feedbacks.map((f) => f.feedbackId),
					['channel_mute'],
					id,
				)
			if (!id.startsWith('check_')) continue
			assert.deepEqual(preset.steps, [{ down: [], up: [] }])
			for (const feedback of preset.feedbacks) assert.ok(feedbacks[feedback.feedbackId])
		}
	}
})

test('variables on presets exist and never use the "this" label, which Companion leaves unresolved', () => {
	for (const model of Object.values(ModelType)) {
		const variables = GetVariableDefinitions(model)
		let checked = 0
		for (const [id, preset] of Object.entries(GetPresets(model).presets)) {
			for (const [, label, name] of preset.style.text.matchAll(/\$\(([^:)]+):([^)]+)\)/g)) {
				assert.equal(label, 'mackie-dlzcreator', id)
				assert.ok(name in variables, `${id}: ${name}`)
				checked++
			}
		}
		assert.ok(checked > 30)
	}
})

test('post-fader tracks can be switched and, like the USB output, are locked while recording', async () => {
	const { sent, state, run, logs, feedback } = fixture({ 'settings.rec.postFader': 0, 'settings.rec.toComputer': 0 })
	assert.equal(GetVariableValues(state).usb_track_tap, 'Pre-Fader')
	assert.equal(feedback('usb_post_fader'), false)
	await run('usb_post_fader', { value: 'toggle' })
	assert.deepEqual(sent, [{ 'settings.rec.postFader': 1 }])
	state.update({ 'settings.rec.postFader': 1 })
	assert.equal(GetVariableValues(state).usb_track_tap, 'Post-Fader')
	assert.equal(feedback('usb_post_fader'), true)
	for (const recState of [1, 2, 3, 4]) {
		state.update({ recState })
		await run('usb_post_fader', { value: '0' })
		await run('usb_output_mode', { value: '1' })
	}
	assert.equal(sent.length, 1)
	assert.equal(logs.filter(([severity]) => severity === 'warn').length, 8)
	state.update({ recState: 5 })
	await run('usb_post_fader', { value: '0' })
	assert.deepEqual(sent.at(-1), { 'settings.rec.postFader': 0 })
	assert.equal(GetVariableValues(fixture().state).usb_track_tap, 'Unknown')
})
