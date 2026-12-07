// Log only fixed classifications: never Redis messages, URLs, keys or request bodies.
const known = new Set(['ECONNREFUSED','ECONNRESET','ETIMEDOUT','EHOSTUNREACH','ENOTFOUND','EPIPE','NOAUTH','WRONGPASS','NOPERM','READONLY','MISCONF','OOM','NOSCRIPT','ClientClosedError','ClientOfflineError','SocketClosedUnexpectedlyError','SocketTimeoutError','ConnectionTimeoutError','TimeoutError','TimeoutReadError','AbortError','AbortReadError']);
export function errorCategory(error: unknown): string {
  let current:any=error, result='UNKNOWN';
  for(let depth=0;current&&depth<5;depth++,current=current.cause){
    const prefix=typeof current.message==='string'?current.message.split(/[\s:]/,1)[0]:'';
    for(const candidate of [current.code,current.constructor?.name,prefix])if(known.has(candidate)){result=candidate;break;}
  }
  return result;
}
export function createReporter(write:(record:Record<string,unknown>)=>void=record=>console.error(JSON.stringify(record)),now=Date.now){
  const buckets=new Map<string,{at:number;suppressed:number}>();
  return (event:string,component:string,error?:unknown,requestId?:string,throttle=true)=>{
    const key=`${event}:${component}`,time=now(),previous=buckets.get(key);
    if(throttle&&previous&&time-previous.at<30000){previous.suppressed++;return;}
    const suppressed=previous?.suppressed??0;
    if(buckets.size>=128&&!buckets.has(key))buckets.delete(buckets.keys().next().value!);
    buckets.set(key,{at:time,suppressed:0});
    write({time:new Date(time).toISOString(),event,component,...(error!==undefined?{category:errorCategory(error)}:{}),...(requestId?{requestId}:{}),...(suppressed?{suppressed}: {})});
  };
}
export const report=createReporter();
