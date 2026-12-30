import {copyFileSync, statSync} from 'node:fs'
import {join} from 'node:path'

// Follow the product order on the photographed wall, not the print shop numbers.
const source=process.argv[2]
if(!source)throw Error('请提供科荟展厅喷画微信版文件夹路径')
const order=[1,3,2,9,4,6,7,5,8,10]
const posters=order.map((n,i)=>['52x112cm喷画-a'+String(n).padStart(2,'0')+'.jpg','product'+(i+1)+'.jpg'])
posters.push(['80x108cm喷画-a01.jpg','about.jpg'],['80x108cm喷画-a02.jpg','honor.jpg'])
for(const [name] of posters){
  if(!statSync(join(source,name)).isFile())throw Error('缺少喷画 '+name)
}
for(const [name,target] of posters){
  copyFileSync(join(source,name),join('web/walk/assets',target))
  console.log(name,'->',target)
}
