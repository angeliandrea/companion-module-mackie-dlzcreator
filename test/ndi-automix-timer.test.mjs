import assert from 'node:assert/strict'
import { test } from 'node:test'
import { GetActions } from '../dist/actions.js'
import { GetFeedbacks } from '../dist/feedbacks.js'
import { GetVariableDefinitions, GetVariableValues } from '../dist/variables.js'
import { DlzState } from '../dist/state.js'
import { ModelType } from '../dist/constants.js'

function fixture(data = {}) {
	const state = new DlzState({ log() {} })
	state.setModelOverride(ModelType.DlzCreator)
	state.update({ cmd: 'INIT', data })
	state.setAvailable(true)
	const sent = []
	const connection = {
		ready: true,
		pendingWrites: 0,
		setState: (key, value) => sent.push([key, value]),
		sendCommand: (cmd, args) => sent.push([cmd, args]),
		requestCommand: async (cmd, args) => sent.push([cmd, args]),
		synchronize: async () => {},
	}
	const actions = GetActions(connection, state, { log() {} })
	return {
		state,
		sent,
		run: async (id, options = {}) => actions[id].callback({ options }, {}),
		feedback: (id, options = {}) => GetFeedbacks(state)[id].callback({ options }, {}),
	}
}

test('AutoMix priority and auto gain stop use the native protocol', async () => {
	const { sent, run, feedback } = fixture({ 'i.0.amixweight': 3, 'i.1.amixweight': 0 })
	await run('input_automix_priority', { channel: 'i.1.', priority: '1' })
	await run('input_autogain_stop', { channel: 'i.2.' })
	assert.deepEqual(sent, [
		['i.1.amixweight', 1],
		['i.2.autogain', 0],
		['AUTO_GAIN_STOP', { idx: 2 }],
	])
	assert.equal(feedback('input_automix_priority', { channel: 'i.0.', priority: '3' }), true)
	assert.equal(feedback('input_automix_priority', { channel: 'i.1.', priority: '3' }), false)
	assert.equal(feedback('input_automix_priority', { channel: 'i.3.', priority: '0' }), false)
})

test('NDI output is locked while recording and malformed sources are refused', async () => {
	const { state, sent, run, feedback } = fixture({ 'settings.ndi.mode': 1, recState: 1 })
	await run('ndi_output', { mode: '2' })
	assert.deepEqual(sent, [])
	state.update({ recState: 0 })
	await run('ndi_output', { mode: '2' })
	await run('ndi_source', { source: ' STUDIO-PC (vMix - Output 1) ' })
	await run('ndi_list')
	assert.deepEqual(sent, [
		['settings.ndi.mode', 2],
		['NDI_SAVE', { connectedSource: 'STUDIO-PC (vMix - Output 1)' }],
		['NDI_LIST_NETWORK_DEVICE', {}],
	])
	for (const source of ['', 'STUDIO-PC', 'STUDIO-PC ()']) await run('ndi_source', { source })
	assert.equal(sent.length, 3)
	assert.equal(feedback('ndi_output', { mode: '1' }), true)
})

test('timer, NDI and lock variables are readable and the lock code is never exposed', () => {
	const { state, feedback } = fixture({
		timerState: 1,
		timerTime: 65,
		lock: '4711',
		'settings.ndi.mode': 2,
		'settings.ndi.source': 'STUDIO-PC (vMix)',
		'i.0.amixweight': 3,
	})
	const values = GetVariableValues(state)
	assert.equal(values.timer_state, 'Running')
	assert.match(values.timer_time, /1:05$/)
	assert.equal(values.ndi_output, 'Stereo')
	assert.equal(values.ndi_source, 'STUDIO-PC (vMix)')
	assert.equal(values.i_0_automix_priority, 'High')
	assert.equal(values.i_1_automix_priority, 'Unknown')
	assert.equal(values.screen_lock, 'LOCKED')
	assert.ok(!JSON.stringify(values).includes('4711'))
	assert.equal(feedback('screen_locked'), true)
	assert.equal(feedback('timer_running'), true)
	const empty = GetVariableValues(fixture().state)
	assert.deepEqual([empty.screen_lock, empty.timer_state, empty.ndi_output], ['Unknown', 'Unknown', 'Unknown'])
	state.update({ lock: '' })
	assert.equal(feedback('screen_locked'), false)
	const definitions = GetVariableDefinitions(ModelType.DlzCreator)
	for (const id of ['ndi_sources', 'ndi_output', 'timer_time', 'screen_lock']) assert.ok(definitions[id], id)
})
