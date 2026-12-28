import fs from 'node:fs';
import assert from 'node:assert/strict';
import JSON5 from 'json5';

// KRX short names, checked against the 2026-12-24 public close. Keep
// historical listings, legal names in filings and stable company IDs intact.
const listings = [
  // https://kind.krx.co.kr/common/disclsviewer.do?acptno=20260918000097&method=search
  ['auto','381970','케이카','K Car','KG모빌리티플랫폼','KG Mobility Platform'],
  // https://kind.krx.co.kr/common/companysummary.do?method=searchCompanySummary&strIsurCd=00064
  ['bio','000640','동아쏘시오홀딩스','Dong-A Socio Holdings','동아제약','Dong-A Pharmaceutical'],
  // https://cdn.financialreports.eu/financialreports/media/filings/17054/2026/RNS/17054_rns_2026-12-16_96f0cf8e-d6d0-445c-bf1c-f2f4aca4f2e3.html
  ['bio','086450','동국제약','DongKook Pharmaceutical Co.,Ltd.','DK센텔리안','DK Centellian'],
];
for (const sector of ['auto','bio']) {
  const files = [sector+'/korea_'+sector+'_map.html','data/netmap/'+sector+'.json'];
  if (sector==='bio') files.push('bio/korea_bio_map.inline.js');
  for (const path of files) {
    const original=fs.readFileSync(path,'utf8');
    let text=original;
    for (const [group,ticker,oldKo,oldEn,ko,en] of listings) {
      if (group!==sector) continue;
      if (path.endsWith('.json')) {
        const graph=JSON.parse(text);
        const node=graph.nodes.find(n=>n.ticker===ticker);
        assert.ok(node,ticker);
        node.nameKo=ko;
        node.nameEn=en;
        for(const edge of graph.edges){
          if(edge.source===node.id||edge.target===node.id){
            if(edge.labelKo)edge.labelKo=edge.labelKo.replaceAll(oldKo,ko);
            if(edge.labelEn)edge.labelEn=edge.labelEn.replaceAll(oldEn,en);
          }
        }
        text=JSON.stringify(graph,null,2)+'\n';
      } else {
        for (const [from,to] of [[oldKo,ko],[oldEn,en]]) {
          for (const [left,right] of [["'","'"],['"','"'],['>','<'],['"', ' ('+ticker+',']]) {
            text=text.replaceAll(left+from+right,left+to+right);
          }
        }
        if (text.includes('const koreanCompanies = ')) {
          const companies=JSON5.parse(text.split('const koreanCompanies = ')[1].split(/;\s*\r?\n/)[0]);
          const c=companies.find(c=>c.ticker===ticker);
          assert.deepEqual([c?.name,c?.nameEn],[ko,en],ticker);
        }
      }
    }
    if (text!==original) fs.writeFileSync(path,text);
  }
}
