/* Merge the catalog index without loading any music, artwork, or chart bytes. */
(() => {
  'use strict';
  const collectionFields=['collectionId','collectionTitle','collectionOrder','chapter','songOrder'];
  const difficultyOrder={EZ:0,HD:1,IN:2,AT:3,SP:4};
  // Updates beyond the bundled catalog. Chart fingerprints use the importer's
  // canonical JSON so renaming or reformatting a file preserves its identity.
  const vivid = {collectionId:'collection-vivid-stasis', collectionTitle:'Chapter EX-vivid/stasis 精选集', collectionOrder:33.5};
  const releaseSongs = [
    {id:'STARGAZERS.proxime', name:'STARGAZERS', composer:'proxime()', illustrator:'57_dayo [edited by Stelli]', ...vivid, tiers:{
      EZ:[5.5, 'Phigros Chart Team', 5978592, '4e943e35a0aeb9053aec6034403d7fc19ed0f8decd29b130a60c84341e00fbd2'],
      HD:[11.4, 'Phigros Chart Team', 6024014, 'f214e799f2a3bfc4104f50c2787c15c983fe95a80e00b662fee8665ebaecc85e'],
      IN:[16.3, 'Phigros Chart Team', 9794798, '0b49cddb9418bf3f8bbc115ad1f40f86fee6298e20120167ecb10439b1bc1f76'],
      AT:[17.3, 'Phigros Chart Team', 10294141, '8989240a35591e13922a15e883d95138cb5addd3217ae06cf57cd242f9db05fe']
    }},
    {id:'OMG.DopamnevszEnsEn', name:'OMG', composer:'Dopam!ne vs zEnsEn', illustrator:'古テ壱',
      collectionId:'collection-85dc97980502', collectionTitle:'Chapter EX-TAKUMI³ 精选集', collectionOrder:26, tiers:{
        EZ:[3.5, 'Akko', 363930, '7c6878def77452bf32168caefd8adb90558e925f35e042b2f7cfc2340b5861da'],
        HD:[8.6, 'Akko', 1239864, '93b54e0e70861085f846d918381d6257a1db6bcd069634a0f98411c0173c269f'],
        IN:[15.2, 'MAS', 3611520, '88f9d130f2bc3665e3cee58a7a116929a054219b1b08b9a7b20852a9895acc27']
    }},
    {id:'InvertedWorld.ARForest', name:'Inverted World', composer:'ARForest', illustrator:'Mechari (青鸟 modified)',
      collectionId:'collection-b1b2f1d0bb99', collectionTitle:'Chapter EX-Rotaeno 精选集', collectionOrder:22, tiers:{
        AT:[16.5, 'ʇǝzɐɓɐW', 6994628, 'd59a52e30df69fb53c1e346551093fb51f28df37d16c1dbc64a4779276b97b03']
    }}
  ];
  const movedToVivid = new Set(['FixationsTowardtheStars.Foodbot', 'valorstarcross.LundyvsWyvren']);
  const candidates = new Map();
  for (const song of releaseSongs) {
    for (const [tier, [difficulty, charter, length, digest]] of Object.entries(song.tiers)) {
      if (!candidates.has(length)) candidates.set(length, []);
      candidates.get(length).push({song, tier, difficulty, charter, digest});
    }
  }
  async function recognizeChart(canonicalText, hashText) {
    const matches = candidates.get(canonicalText.length);
    if (!matches) return null;
    const digest = await hashText(canonicalText);
    const match = matches.find(candidate => candidate.digest === digest);
    if (!match) return null;
    const {song, tier, difficulty, charter} = match;
    return {releaseSongId:song.id, name:song.name, composer:song.composer, illustrator:song.illustrator,
      charter, difficultyClass:tier, difficulty, level:`${tier} Lv.${Math.floor(difficulty)}`,
      collectionId:song.collectionId, collectionTitle:song.collectionTitle, chapter:song.collectionTitle, collectionOrder:song.collectionOrder};
  }
  function songId(entry) {
    const hash=String(entry?.audioHash||'');
    return hash.startsWith('reference-song:')?hash.slice('reference-song:'.length):String(entry?.songId||entry?.meta?.songId||entry?.thumbnailKey||'');
  }
  function chartIdentity(entry) {
    const song=entry?.audioHash||songId(entry),tier=String(entry?.meta?.difficultyClass||'').toUpperCase(),variant=Number(entry?.meta?.variant)||0;
    return song&&tier?`${song}\u0000${tier}\u0000${variant}`:'';
  }
  function assignCollection(entry,assignments,collections) {
    // A chart can have its own SP/event collection, independent of the base song.
    if(entry.meta?.collectionId)return false;
    let assignment=assignments?.[songId(entry)];
    const special=String(entry.meta?.difficultyClass).toUpperCase()==='SP'&&collections?.find(collection=>collection.id==='special');
    if(special)assignment={...assignment,collectionId:special.id,collectionTitle:special.title,chapter:special.title,collectionOrder:special.order};
    if(!assignment)return false;
    entry.meta={...entry.meta};
    let changed=false;
    for(const key of collectionFields)if(assignment[key]!=null&&entry.meta[key]!==assignment[key]){
      entry.meta[key]=assignment[key];changed=true;
    }
    return changed;
  }
  function numberOrder(value) {
    return value!=null&&value!==''&&Number.isFinite(Number(value))?Number(value):Number.MAX_SAFE_INTEGER;
  }
  function install({entries,assets,hostedManifest,catalog=globalThis.PhiFullCatalog}={}) {
    if(!Array.isArray(entries)||!Array.isArray(assets)||!hostedManifest||typeof hostedManifest!=='object')
      throw new TypeError('曲库合并需要歌曲、资源索引和媒体清单');
    if(!catalog)return {available:false,addedEntries:0,addedAssets:0,totalEntries:entries.length,totalAssets:assets.length};
    if(!Array.isArray(catalog.entries)||!Array.isArray(catalog.assets))throw new TypeError('完整曲库索引格式无效');
    const entryIds=new Set(entries.map(entry=>String(entry.id))),identities=new Set(entries.map(chartIdentity).filter(Boolean)),
      assetIds=new Set(assets.map(asset=>String(asset.id)));
    let updatedEntries=0,addedEntries=0,addedAssets=0;
    for(const entry of entries)if(assignCollection(entry,catalog.collectionAssignments,catalog.collections))updatedEntries++;
    for(const source of catalog.entries){
      if(!source||!source.id)continue;
      const id=String(source.id),identity=chartIdentity(source);
      if(entryIds.has(id)||(identity&&identities.has(identity)))continue;
      const entry={...source,meta:{...source.meta},files:source.files?.map(file=>({...file}))};
      assignCollection(entry,catalog.collectionAssignments,catalog.collections);
      entries.push(entry);entryIds.add(id);if(identity)identities.add(identity);addedEntries++;
    }
    for(const asset of catalog.assets){
      if(!asset?.id||assetIds.has(String(asset.id)))continue;
      assets.push({...asset});assetIds.add(String(asset.id));addedAssets++;
    }
    // Keep the existing tracks and their network-quality choices authoritative.
    for(const key of ['audio','artwork']){
      if(!hostedManifest[key])hostedManifest[key]={};
      for(const [id,spec]of Object.entries(catalog[key]||{}))
        if(!Object.hasOwn(hostedManifest[key],id))hostedManifest[key][id]=spec;
    }
    for (const entry of entries) {
      if (movedToVivid.has(songId(entry)) && entry.meta?.difficultyClass !== 'SP' && entry.meta?.collectionId !== vivid.collectionId) {
        entry.meta = {...entry.meta, ...vivid, chapter:vivid.collectionTitle};
        updatedEntries++;
      }
    }
    entries.sort((a,b)=>numberOrder(a.meta?.collectionOrder)-numberOrder(b.meta?.collectionOrder)||
      numberOrder(a.meta?.songOrder)-numberOrder(b.meta?.songOrder)||
      (difficultyOrder[String(a.meta?.difficultyClass).toUpperCase()]??9)-(difficultyOrder[String(b.meta?.difficultyClass).toUpperCase()]??9)||
      (Number(a.meta?.variant)||0)-(Number(b.meta?.variant)||0));
    return {available:true,version:catalog.version,addedEntries,addedAssets,updatedEntries,totalEntries:entries.length,
      totalSongs:new Set(entries.map(entry=>entry.audioHash||songId(entry)||entry.name||entry.id)).size,totalAssets:assets.length,
      coverage:catalog.coverage||null};
  }
  globalThis.PhiCatalogRuntime=Object.freeze({install, releaseSongs, recognizeChart});
})();
