// Test transport for the compiled app. Production always calls the real provider.
const realFetch=globalThis.fetch;
globalThis.fetch=async (url,options)=>{
  const target=new URL(String(url instanceof Request?url.url:url));
  if(target.origin+target.pathname!=='https://api.anthropic.com/v1/messages')return realFetch(url,options);
  const request=JSON.parse(options.body);
  const content=request.messages[0].content;
  const context=JSON.parse(content.find(part=>part.type==='text').text);
  const headers=new Headers(options.headers);
  const key=headers.get('x-api-key')??headers.get('authorization')?.replace(/^Bearer /,'');
  if (!request.stream || key!=='browser-test-transport' ||
      !request.system.includes('untrusted data') ||
      (context.question.includes('image question') && !content.some(part=>part.type==='image'&&part.source.type==='base64')) ||
      !context.evidence.some(item=>item.source==='S1' && item.text.includes('last-in first-out'))) {
    return Response.json({type:'error',error:{type:'invalid_request_error',message:'fixture rejected request'}},{status:400});
  }
  const encoder=new TextEncoder();
  const event=data=>encoder.encode('event: '+data.type+'\ndata: '+JSON.stringify(data)+'\n\n');
  const text=delta=>event({type:'content_block_delta',index:0,delta:{type:'text_delta',text:delta}});
  return new Response(new ReadableStream({
    start(controller){
      controller.enqueue(event({type:'message_start',message:{id:'msg_fixture',type:'message',role:'assistant',model:request.model,
        content:[],stop_reason:null,stop_sequence:null,usage:{input_tokens:1,output_tokens:0}}}));
      controller.enqueue(event({type:'content_block_start',index:0,content_block:{type:'text',text:''}}));
      controller.enqueue(text('A stack removes the last item added first'));
      controller.enqueue(text(context.question.includes('invalid')?' [S6]':'. [S1]'));
      controller.enqueue(event({type:'content_block_stop',index:0}));
      controller.enqueue(event({type:'message_delta',delta:{stop_reason:'end_turn',stop_sequence:null},usage:{output_tokens:12}}));
      controller.enqueue(event({type:'message_stop'}));
      controller.close();
    },
  }),{headers:{'Content-Type':'text/event-stream'}});
};
