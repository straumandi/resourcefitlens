import http from 'node:http';
// Candidate deliberately adds CPU work. This is a controlled smoke fixture, not a benchmark claim.
const candidate=process.env.VARIANT==='candidate';
http.createServer((req,res)=>{if(req.url==='/health'){res.end('ready');return;}let value=0;const rounds=candidate?2000000:10000;for(let i=0;i<rounds;i++)value=Math.sin(i)+value*0.0001;res.setHeader('Content-Type','application/json');res.end(JSON.stringify({ok:true,value}));}).listen(3000,'0.0.0.0');
