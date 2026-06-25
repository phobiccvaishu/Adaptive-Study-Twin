const https = require('https');

const getJson = (url) => new Promise((res) => {
  https.get(url, { headers: { 'User-Agent': 'AdaptiveStudyTwin/1.0' } }, (response) => {
    let data = '';
    response.on('data', (chunk) => data += chunk);
    response.on('end', () => {
      try { res(JSON.parse(data)); } catch (e) { res(null); }
    });
  }).on('error', () => res(null));
});

async function test() {
  const query = "Wumpus World";
  console.log("Searching for:", query);
  
  // 1. Wikipedia Summary
  const wikiSummaryUrl = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(query.replace(/\s+/g, '_'))}`;
  const summary = await getJson(wikiSummaryUrl);
  if (summary && summary.originalimage) {
    console.log("Found in Summary:", summary.originalimage.source);
    return;
  }

  // 2. Wikipedia Search
  const searchUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&format=json&origin=*`;
  const searchData = await getJson(searchUrl);
  if (searchData && searchData.query.search.length > 0) {
    const bestPage = searchData.query.search[0].title;
    console.log("Found page:", bestPage);
    const pageImgUrl = `https://en.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(bestPage)}&prop=pageimages&format=json&pithumbsize=1000`;
    const pageImgData = await getJson(pageImgUrl);
    const pages = pageImgData.query.pages;
    const pId = Object.keys(pages)[0];
    if (pId !== '-1' && pages[pId].thumbnail) {
      console.log("Found in Page Search:", pages[pId].thumbnail.source);
      return;
    }
  }

  // 3. Commons Search
  const commonsUrl = `https://commons.wikimedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&srnamespace=6&format=json&origin=*`;
  const commonsData = await getJson(commonsUrl);
  if (commonsData && commonsData.query.search.length > 0) {
    const bestFile = commonsData.query.search[0].title;
    console.log("Found in Commons:", bestFile);
  }
}

test();
