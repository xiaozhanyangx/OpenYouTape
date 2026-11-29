export function confirmedPublishChain(chain,{assertActive=()=>{}}={}){
 let block;
 return {
  async send(tx){
   assertActive();
   const receipt=await chain.send(tx);
   if(receipt?.blockNumber!=null){
    const confirmed=BigInt(receipt.blockNumber);
    if(block===undefined||confirmed>block)block=confirmed;
   }
   return receipt;
  },
  async call(tx){
   const tag=block===undefined?'latest':'0x'+block.toString(16);
   for(let attempt=0;;attempt++){
    assertActive();
    try{return await chain.call(tx,tag);}
    catch(error){
     const message=error?.shortMessage+' '+error?.message+' '+error?.info?.error?.message;
     if(tag==='latest'||!/(header not found|unknown block|block not found|block is not available|requested block number.*not available)/i.test(message))throw error;
     if(attempt===4)throw new Error('交易已确认，但 RPC 尚未同步到区块 '+block.toString()+ '，请稍后重新生成发布计划',{cause:error});
     await new Promise(resolve=>setTimeout(resolve,650));
    }
   }
  },
 };
}
