// Use the unique scene mesh name, or replace object with region: {center:[x,y,z], size:[w,h,d]} in metres.
const mainCamera={id:'cam_main',label:'实验室主摄像头',fps:25}
const demo = {
  distance:2.15,
  camera:mainCamera,
  images:[
    {name:'演示台全景',src:'assets/board-hd.jpg'},
    {name:'电表细节',src:'assets/detail.jpg'}
  ],
  // A public, embeddable HTTPS player. Never put credentials or an RTSP URL here.
  liveUrl:'',
  videos:[
    {name:'演示台',src:'assets/meter-walk.mp4'},
    {name:'展厅实拍',src:'assets/showroom.mp4',scope:'showroom'}
  ]
}

export const devices = [
  {
    ...demo,
    object:'meter-single',
    name:'单相电能表',
    location:'电能表现场模拟演示台 · 左侧',
    description:'计量单相电路的用电量，常见于家庭用电。'
  },
  {
    ...demo,
    object:'meter-three-four',
    name:'三相四线电能表',
    location:'电能表现场模拟演示台 · 中间',
    description:'用于带中性线的三相电路，可计量照明和动力设备的总用电量。'
  },
  {
    ...demo,
    object:'meter-three-three',
    name:'三相三线电能表',
    location:'电能表现场模拟演示台 · 右侧',
    description:'计量不带中性线的三相电路用电量，常用于工业动力设备。'
  },
  {
    object:'product lightbox 1',
    distance:4.8,
    name:'PEC-H3A 三相电能表现场校验仪',
    location:'产品灯箱 · 01',
    description:'用于校验电能表误差、检查接线和测量谐波。',
    camera:mainCamera,
    images:[{name:'产品展板',src:'assets/product1.jpg',caption:'PEC-H3A · 产品展板'}],
    labModel:'DF6373',
    controls:true,
    specs:[
      ['准确度','0.05 级、0.1 级'],
      ['谐波测量','最高 51 次'],
      ['通讯接口','USB、COM、蓝牙、WiFi'],
      ['供电方式','TV 或锂电池']
    ]
  }
]
