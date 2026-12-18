// Test transport for the compiled app. Production always calls the real provider.
// Handles the Claude Messages API and OpenAI-compatible /chat/completions (Gemini, Groq, OpenRouter, Ollama).
const realFetch=globalThis.fetch;
const encoder=new TextEncoder();
const answerText=context=>['A stack removes the last item added first',context.question.includes('invalid')?' [S6]':'. [S1]'];
const sse=(lines)=>new Response(new ReadableStream({start(controller){for(const line of lines)controller.enqueue(encoder.encode(line));controller.close();}}),
  {headers:{'Content-Type':'text/event-stream'}});
const valid=(stream,key,system,context,hasImage)=>stream&&key==='browser-test-transport'&&system.includes('untrusted data')&&
  (!context.question.includes('image question')||hasImage)&&context.evidence.some(item=>item.source==='S1'&&item.text.includes('last-in first-out'));
globalThis.fetch=async (url,options)=>{
  const target=new URL(String(url instanceof Request?url.url:url));
  const headers=new Headers(options?.headers);
  const key=headers.get('x-api-key')??headers.get('authorization')?.replace(/^Bearer /,'');
  if(target.pathname.endsWith('/chat/completions')&&key==='browser-test-transport'){
    const request=JSON.parse(options.body);
    const content=request.messages[1].content;
    const context=JSON.parse(content.find(part=>part.type==='text').text);
    if(!valid(request.stream,key,request.messages[0].content,context,content.some(part=>part.type==='image_url'&&part.image_url.url.startsWith('data:image/'))))
      return Response.json({error:{code:400,status:'INVALID_ARGUMENT',message:'fixture rejected request'}},{status:400});
    const chunk=data=>'data: '+JSON.stringify(data)+'\n\n';
    return sse([...answerText(context).map(text=>chunk({choices:[{index:0,delta:{content:text}}]})),
      chunk({choices:[{index:0,delta:{},finish_reason:'stop'}]}),'data: [DONE]\n\n']);
  }
  if(target.origin+target.pathname!=='https://api.anthropic.com/v1/messages')return realFetch(url,options);
  const request=JSON.parse(options.body);
  const content=request.messages[0].content;
  const context=JSON.parse(content.find(part=>part.type==='text').text);
  if (!valid(request.stream,key,request.system,context,content.some(part=>part.type==='image'&&part.source.type==='base64'))) {
    return Response.json({type:'error',error:{type:'invalid_request_error',message:'fixture rejected request'}},{status:400});
  }
  const event=data=>'event: '+data.type+'\ndata: '+JSON.stringify(data)+'\n\n';
  return sse([
    event({type:'message_start',message:{id:'msg_fixture',type:'message',role:'assistant',model:request.model,
      content:[],stop_reason:null,stop_sequence:null,usage:{input_tokens:1,output_tokens:0}}}),
    event({type:'content_block_start',index:0,content_block:{type:'text',text:''}}),
    ...answerText(context).map(text=>event({type:'content_block_delta',index:0,delta:{type:'text_delta',text}})),
    event({type:'content_block_stop',index:0}),
    event({type:'message_delta',delta:{stop_reason:'end_turn',stop_sequence:null},usage:{output_tokens:12}}),
    event({type:'message_stop'}),
  ]);
};
