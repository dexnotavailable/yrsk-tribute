#version 430
uniform sampler2D substrate;
uniform sampler2D grain;
uniform sampler2D elevation;
uniform sampler2D state;
uniform sampler2D drift;
uniform vec2 size;
uniform bool portrait;
uniform float turn;
layout(location=0) out vec4 frag;
layout(location=1) out vec4 motion;
const vec2 area=vec2(2.4,1.6);
const vec2 sea=vec2(.671,.741);
const vec2 coast=vec2(.741,-.671);
const mat2 spin=mat2(.8,.6,-.6,.8);
const vec3 sun=vec3(1.,.96,.834);

float sat(float value) {
    return clamp(value,0.,1.);
}
vec2 orbit(float frequency) {
    return vec2(cos(turn*frequency),sin(turn*frequency));
}
vec4 noise4(vec2 point) {
    vec2 cell=floor(point);
    vec2 part=fract(point);
    return textureLod(grain,(cell+part*part*(3.-2.*part)+.5)/512.,0.);
}
float fbm(vec2 point) {
    float signal=0.;
    float weight=.5;
    for(int level=0;level<5;level++) {
        signal+=weight*noise4(point).x;
        weight*=.52;
        point=spin*point*2.03+vec2(7.13,27.1);
    }
    return signal;
}
vec2 circles(vec2 point) {
    vec2 cell=floor(point);
    vec2 part=fract(point);
    vec2 near=vec2(4.);
    for(int vertical=-1;vertical<=1;vertical++)
        for(int horizontal=-1;horizontal<=1;horizontal++) {
            vec2 offset=vec2(horizontal,vertical);
            vec2 seed=textureLod(grain,(cell+offset+.5)/512.,0.).xy;
            vec2 delta=offset+seed*.94+.03-part;
            float value=dot(delta,delta);
            near=vec2(min(near.x,value),min(near.y,max(near.x,value)));
        }
    return sqrt(near);
}

float lace(vec2 field) {
    vec2 pair=circles(field);
    float rim=pair.y-pair.x;
    return (1.-smoothstep(.018,.17,rim))*(.34+.66*smoothstep(.16,.49,pair.x));
}
vec2 ripples(vec2 water) {
    vec2 result=vec2(0.);
    float gain=.68;
    for(int step=0;step<5;step++) {
        vec2 shift=orbit(float(1+step))*.62;
        result+=(noise4(water+shift).zy-.5)*gain;
        water=water*spin*2.05;
        gain*=.64;
    }
    return result;
}
float stars(vec2 point,float time) {
    vec2 cell=floor(point);
    vec4 randoms=textureLod(grain,(cell+.5)/512.,0.);
    vec2 delta=abs(fract(point)-.5-.5*(randoms.yz-.5));
    float flash=pow(sat(sin(randoms.x*894.+time*6.)),18.);
    float ray=exp(-135.*min(delta.x,delta.y)-12.*max(delta.x,delta.y));
    return step(.82,randoms.w)*flash*(ray*2.+.44*exp(-70.*dot(delta,delta)));
}
void main() {
    vec2 screen=gl_FragCoord.xy/size;
    vec2 center=portrait?vec2(.528,.515):vec2(.626,.47);
    vec2 point=(screen-center)*vec2(size.x/size.y,-1.)*(portrait?1.135:.95);
    if(portrait) point=mat2(.994522,.104528,-.104528,.994522)*point;
    vec2 uv=.5+point/area;
    float across=dot(point,sea);
    float along=dot(point,coast);
    vec2 plane=vec2(along,across);
    vec2 texel=1./area;
    vec3 plate=textureLod(substrate,uv,0.).rgb;
    float altitude=texture(elevation,uv).r;
    float glass=smoothstep(.114,.236,altitude);
    vec4 salt=noise4(point*580.);
    vec2 chop=noise4(point*73.+.22*orbit(3.)).yz-.5;
    vec2 detail=ripples(plane*vec2(12.,19.)+.44*orbit(2.));
    vec2 sampleUV=uv+(.011*detail+.0038*chop+.0014*(salt.rg-.5))*texel;
    vec4 fluid=texture(state,sampleUV);
    vec4 trace=texture(drift,sampleUV);
    vec2 velocity=fluid.yz/max(fluid.x,.0005);
    float depth=fluid.x;
    vec2 base=point+vec2(.052,.136);
    float wash=0.;
    if(length(base)<.19) {
        float west=textureLod(state,.5+vec2(-.16,-.17)/area,0.).r;
        float east=textureLod(state,.5+vec2(.05,-.137)/area,0.).r;
        float reach=smoothstep(.0007,.007,mix(west,east,smoothstep(-.084,.065,base.x)));
        float arc=length(base*vec2(.74,1.))+.009*detail.x+.005*chop.y;
        float ridge=abs(arc-.062)-.027*reach;
        wash=reach*smoothstep(.02,.066,-point.y)*(1.-smoothstep(.004,.031,ridge));
        depth=max(depth,.0046*wash);
    }
    float submerged=1.-smoothstep(.093+.114*wash,.182+.12*wash,altitude);
    float contact=smoothstep(.00048,.00172,depth);
    float water=contact*submerged;
    vec2 flow=portrait?mat2(.994522,-.104528,.104528,.994522)*velocity:velocity;
    float wet=max(trace.y,wash)*submerged;
    motion=vec4(flow*vec2(1.,-1.)*water,water,wet);
    float speckle=noise4(point*260.).x;
    float dapple=fbm(point*4.+.057*orbit(1.));
    float broad=fbm(point*2.6+vec2(3.8,2.6));
    float damp=smoothstep(-.345,-.15,across+.142*(broad-.46)+.045*(dapple-.5));
    vec3 sand=plate;
    sand+=vec3(.081,.045,.021)*(1.-glass);
    sand=mix(sand,sand*vec3(.741,.723,.723)+vec3(.044,.066,.088),damp*(1.-glass));
    sand=mix(sand,sand*vec3(.77,.86,.99),wet);
    sand+=((salt.g-.5)*.078+(speckle-.5)*.049)*(1.-glass);
    sand+=(broad-.52)*vec3(.099,.115,.13);
    vec2 shadowPoint=point+vec2(.157,.132);
    float pool=exp(-pow(abs(shadowPoint.x)/.134,4.)-pow(abs(shadowPoint.y)/.091,4.));
    float lens=abs(shadowPoint.y+.021*cos(shadowPoint.x*25.)+.005*(dapple-.5));
    sand+=pool*(vec3(.018,.036,.071)+vec3(.146,.285,.29)*exp(-lens*125.))*(1.-glass);
    float rim=textureLod(elevation,uv+vec2(.0038,.006)*texel,1.).x;
    sand*=1.-.32*(1.-glass)*smoothstep(.08,.28,rim);
    float arc=fbm(plane*vec2(13.,24.)+.44*orbit(1.));
    float shine=pow(sat((plate.g+plate.b)*.65-.32+.2*arc),6.);
    sand+=vec3(.024,.035,.057)*glass;
    sand+=glass*(sun*shine*(.079+.13*sin(3.*turn+along*18.))+.075*(arc-.48));
    float refraction=lace(plane*vec2(12.,22.)+.19*detail+.71*orbit(2.));
    sand+=vec3(.092,.16,.159)*glass*refraction*smoothstep(-.04,.075,across);
    float cyan=glass*smoothstep(.015,.107,plate.g-plate.r);
    sand-=cyan*vec3(.245,.056,.018);
    sand+=.063*vec3(.47,.93,.99)*glass*wet;
    float fade=exp(-8.*max(-across-.12,0.));
    float shadow=smoothstep(.39,.84,dapple+.21*(broad-.5))*smoothstep(.48,1.18,length(point-.03))*.47;
    sand*=mix(vec3(1.),vec3(.68,.78,.925),shadow);
    float radiance=smoothstep(.38,.73,dapple);
    sand+=radiance*.049*sun;
    float extent=smoothstep(.001,.032,depth);
    vec2 current=plane+vec2(.012,.024)*detail;
    vec2 oscillation=orbit(2.);
    float swing=.036*sin(turn*3.+across*7.+.41*sin(along*5.+turn)-.62);
    vec2 track=current+vec2(along*.017*sin(turn),swing);
    float driftNoise=fbm(track*vec2(20.,28.)+orbit(2.)*.45);
    vec2 rippleUV=uv+(sea*detail.y+coast*detail.x)*(.004+.037*extent)*texel;
    float bends=max(0.,1.-textureLod(elevation,rippleUV,1.).x*7.);
    vec3 underneath=mix(sand,texture(substrate,rippleUV).rgb,.68*bends);
    float bath=1.-exp(-max(depth-.001,0.)*35.);
    float fringe=1.-smoothstep(.001,.018,depth);
    float deep=smoothstep(.009,.079,depth+.023*(broad-.5)+.011*(arc-.5));
    vec3 tint=mix(vec3(.079,.707,.707),vec3(.043,.192,.394),deep);
    vec3 shallow=underneath*vec3(.76,.94,.975)+vec3(.036,.046,.052);
    vec3 ocean=mix(shallow,tint,bath);
    ocean+=vec3(.011,.055,.078)*(driftNoise-.37);
    vec2 folds=track*vec2(8.,12.)+orbit(1.)*.8;
    vec2 warp=(noise4(folds+oscillation*.5).xz-.5)*.91+detail*.31;
    vec2 pattern=folds+warp;
    float focus=lace(pattern)*smoothstep(.3,.63,driftNoise);
    float glints=pow(sat(.38+.68*detail.x+.86*detail.y+.11*(salt.z-.5)),5.);
    float spark=pow(sat(.34+.86*detail.y-.37*detail.x+.22*chop.x),9.);
    ocean+=vec3(.27,.44,.38)*focus*(.12+.58*(1.-deep))*extent*(.36+.8*arc);
    vec3 reflected=vec3(.54,.78,.99);
    ocean=mix(ocean,reflected,.134+.23*detail.y+.23*(dapple-.45));
    float breakerPhase=turn*9.+38.*across+1.1*sin(13.*along+turn*2.)+2.*detail.x;
    float rolling=smoothstep(.5,.95,cos(breakerPhase))*(.3+.7*driftNoise);
    float reflectedLine=smoothstep(.942,.996,cos(breakerPhase-.19))*smoothstep(.52,.71,driftNoise);
    ocean+=vec3(.078,.113,.097)*rolling+vec3(.39,.34,.23)*reflectedLine;
    ocean+=sun*(glints*.73+spark*.82)+(.087*detail.y+.051*detail.x)*vec3(.68,.98,1.);
    float deformation=fbm(plane*vec2(28.,53.)+detail+.47*orbit(2.))-.5;
    vec2 shreds=track*vec2(8.5,16.)+.26*detail+.083*chop+.22*warp;
    float web=lace(shreds)*smoothstep(.32,.61,driftNoise+.16*deformation);
    float storm=fbm(shreds*1.52+detail*.24);
    vec2 bubbles=circles(shreds*7.7+.16*detail);
    float ring=1.-smoothstep(.015,.095,abs(bubbles.x-.245));
    float boiling=trace.x;
    float push=clamp(-dot(velocity,sea)*5.,0.,1.);
    float roller=1.-smoothstep(.012,.024,depth);
    float sheet=sat(.42*boiling+.29*roller+.18*push+.36*fringe);
    sheet*=smoothstep(.0004,.0026,depth);
    float front=1.-smoothstep(.001,.0046,abs(depth-.0038+.005*deformation));
    vec2 pockets=circles(shreds*1.61+vec2(.1,.35)*deformation);
    float lobes=1.-smoothstep(.29,.45,pockets.x+.26*deformation);
    float churn=sheet*.72+deformation*.61+(storm-.49)*.55+.21*lobes;
    float crest=smoothstep(.52,.735,churn);
    float breaker=1.-smoothstep(.002,.021,abs(depth-.018+.021*deformation));
    float white=sat(.69*crest+.5*front+.56*breaker*web+.29*sheet*ring);
    float trail=trace.z*(.42*ring+smoothstep(.46,.68,storm+.13*lobes))*(1.-contact);
    float border=1.-smoothstep(.00004,.00067,abs(depth-.00069));
    float impact=textureLod(elevation,uv,3.7).r;
    float colliding=smoothstep(.035,.145,impact)*smoothstep(.001,.008,depth);
    sand*=1.-smoothstep(.04,.20,impact)*.24*(1.-glass);
    white=sat(white+.92*colliding*(.54+.51*ring+.21*storm));
    float pillow=smoothstep(.44,.73,storm+.16*lobes+.65*deformation-.27*ring);
    vec3 spume=mix(vec3(.48,.705,.835),vec3(.914,.955,.986),pillow);
    spume+=.036*(salt.x-.5);
    ocean*=1.-.35*smoothstep(.0007,.0019,depth)*(1.-smoothstep(.002,.006,depth));
    ocean=mix(ocean,spume,white);
    vec3 color=mix(sand,ocean,water);
    color=mix(color,vec3(.94,.98,1.),sat(trail*.85+border*.43)*submerged);
    vec2 loops=track*vec2(6.3,11.2)+.24*warp+.079*detail+.026*chop;
    vec2 cells=circles(loops);
    float filaments=1.-smoothstep(.01,.096,cells.y-cells.x);
    float foamWeight=(1.-smoothstep(.011,.04,depth+.013*deformation))*(.62+.38*boiling);
    float outline=1.-smoothstep(.00016,.00076,abs(depth-.00198+.0029*deformation+.00087*(storm-.5)));
    float laceValue=filaments*smoothstep(.21,.56,storm+.14*lobes)+.16*ring;
    float filament=smoothstep(.22,.53,laceValue*foamWeight+outline*.83+crest*.26*lobes);
    color=mix(color,vec3(.917,.957,.98),filament*submerged*smoothstep(.00035,.00127,depth));
    float shimmer=stars(point*11.,turn)*sat(water+glass*.9)+stars(point*18.,turn+.5)*glass;
    float flash=pow(sat(.5+.5*cos(turn*3.-along*10.-1.8)),8.)*smoothstep(.8,.994,plate.r)*glass;
    color+=sun*(shimmer+wet*(1.-water)*glints*.36+flash*.63);
    float lum=dot(color,vec3(.27,.64,.09));
    color=mix(vec3(lum),color,1.12);
    color=(color-.5)*1.097+.488;
    color+=vec3(-.011,.014,.052)*(1.-smoothstep(.04,.45,lum));
    vec2 edge=screen-.5;
    color*=1.-.32*dot(edge,edge);
    color+=.032*sun*exp(-2.25*length(screen-vec2(.69,.08)));
    color+=vec3(.02,.028,.056)*smoothstep(.27,.52,dot(edge,edge));
    frag=vec4(color,glass);
}
