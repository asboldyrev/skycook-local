<script setup>
import {computed} from 'vue';
const props=defineProps({name:{type:String,required:true}});
const paths={
pot:'<path d="M4 9h16M6 9v7a3 3 0 0 0 3 3h6a3 3 0 0 0 3-3V9M9 6c0-1 1-2 3-2s3 1 3 2"/>',
steam:'<path d="M8 4c1.5 1.5.5 2.5 0 3.5M12 3c1.6 1.6.5 2.7 0 3.6M16 4c1.5 1.5.5 2.5 0 3.5M4 11h16v4a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4z"/>',
multi:'<path d="M4 10h16M6 10v6a3 3 0 0 0 3 3h6a3 3 0 0 0 3-3v-6M12 6v4M10 6h4M9.5 13.5h.01M12 13.5h.01M14.5 13.5h.01"/>',
flame:'<path d="M12 3s5 4 5 9a5 5 0 0 1-10 0c0-2 1-3 1-3 .5 1.5 2 2 2 2 0-3 2-5 2-8Z"/>',
grain:'<path d="M12 3v18M12 7l3-2M12 7 9 5M12 12l3-2M12 12 9 10M12 17l3-2M12 17l-3-2"/>',
plov:'<path d="M4 12h16M5 12a7 7 0 0 1 14 0M12 5v3M4 16h16"/>',
oven:'<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 9h16M8 6.5h.01M11 6.5h.01"/>',
soup:'<path d="M4 11h16a8 8 0 0 1-16 0ZM8 7c0-1 1-1.5 1-2.5M12 7c0-1 1-1.5 1-2.5M16 7c0-1 1-1.5 1-2.5"/>',
milk:'<path d="M9 4h6l-1 3v11a2 2 0 0 1-2 2h0a2 2 0 0 1-2-2V7zM10 11h4"/>',
yogurt:'<path d="M6 8h12l-1 10a2 2 0 0 1-2 2h-6a2 2 0 0 1-2-2zM9 8V6a3 3 0 0 1 6 0v2"/>',
bolt:'<path d="M13 3 5 13h6l-1 8 8-10h-6z"/>',
warm:'<path d="M4 10h16v5a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4zM12 3v3M8 4v2M16 4v2"/>',
check:'<path d="M5 13l4 4L19 7"/>',alert:'<path d="M12 4 2 20h20zM12 10v4M12 17h.01"/>',
wifi:'<path d="M3 3l18 18M8.5 12.5a5 5 0 0 1 6 0M5 9.5a10 10 0 0 1 3-1.8M12 20h.01"/>',
lock:'<rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
unlock:'<rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 7-2.6"/>',
shield:'<path d="M12 3l7 3v5c0 4.5-3 7.8-7 9-4-1.2-7-4.5-7-9V6zM9.5 12l1.8 1.8L15 10"/>',
sound:'<path d="M4 9v6h3l5 4V5L7 9zM17 9a4 4 0 0 1 0 6"/>',mute:'<path d="M4 9v6h3l5 4V5L7 9zM17 10l4 4M21 10l-4 4"/>',
star:'<path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 17l-5.2 2.6 1-5.8-4.3-4.1 5.9-.9z"/>',
preset:'<path d="M7 4h10a1 1 0 0 1 1 1v15l-6-4-6 4V5a1 1 0 0 1 1-1z"/>',
trash:'<path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13M10 11v6M14 11v6"/>',
minus:'<path d="M6 12h12"/>',plus:'<path d="M12 6v12M6 12h12"/>',
refresh:'<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
edit:'<path d="M4 20h4L18 10l-4-4L4 16zM14 6l4 4"/>',
stop:'<rect x="6" y="6" width="12" height="12" rx="2"/>',catalog:'<path d="M4 6h16M4 12h16M4 18h10"/>',chev:'<path d="M9 5l7 7-7 7"/>',back:'<path d="M15 5l-7 7 7 7"/>',close:'<path d="m6 6 12 12M18 6 6 18"/>',play:'<path d="M7 5v14l12-7z" fill="currentColor" stroke="none"/>',
info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
gear:'<circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.56V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 9 19.4a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.56-1H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.6 9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34 1.7 1.7 0 0 0 1-1.56V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.56 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87 1.7 1.7 0 0 0 1.56 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1Z"/>',
clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
flask:'<path d="M9 3h6M10 3v6l-4 7a2 2 0 0 0 1.7 3h8.6a2 2 0 0 0 1.7-3l-4-7V3M7.5 15h9"/>',
question:'<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.4 2.3c-.6.3-.9.7-.9 1.7M12 17h.01"/>',
bluetooth:'<path d="M7 7l10 10-5 4V3l5 4L7 17"/>',sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>'
};
const markup=computed(()=>paths[props.name==='starFill'?'star':props.name]||paths.pot);
</script>
<template><svg viewBox="0 0 24 24" :fill="name==='starFill'?'currentColor':'none'" stroke="currentColor" :stroke-width="name==='refresh'?2:1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" v-html="markup"></svg></template>
