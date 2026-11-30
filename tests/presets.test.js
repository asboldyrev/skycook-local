import test from 'node:test';
import assert from 'node:assert/strict';
import {loadLibrary,savePreset,toggleFavorite,normalizePreset} from '../src/presets.js';
const p={id:'one',name:' Гречка ',program:2,temp:100,minutes:25,keepWarm:true};
test('empty library and favorite toggle',()=>{const l=loadLibrary(null);assert.deepEqual(l,{favorites:[],presets:[]});const a=toggleFavorite(l,10);assert.deepEqual(a.favorites,[10]);assert.deepEqual(toggleFavorite(a,10),l);assert.throws(()=>toggleFavorite(l,99));});
test('preset roundtrip, edit and copy',()=>{let l=savePreset(loadLibrary(null),p);assert.equal(l.presets[0].name,'Гречка');l=savePreset(l,{...p,minutes:30});assert.equal(l.presets.length,1);assert.equal(l.presets[0].minutes,30);l=savePreset(l,{...p,id:'two'});assert.equal(l.presets.length,2);assert.deepEqual(loadLibrary(JSON.stringify(l)),l);});
test('reject invalid preset parameters and names',()=>{for(const patch of [{name:' '},{program:10},{temp:181},{temp:40,keepWarm:true},{temp:150,minutes:121},{minutes:0},{keepWarm:1}])assert.throws(()=>normalizePreset({...p,...patch}));});
test('corrupt storage rejected rather than silently overwritten',()=>{for(const raw of ['{','{}',JSON.stringify({favorites:[],presets:[p,p]})])assert.throws(()=>loadLibrary(raw));});
test('delay and unknown properties never persisted',()=>{assert.deepEqual(normalizePreset({...p,delay:15,clock:'12:00'}),{...p,name:'Гречка'});});
