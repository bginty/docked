import assert from "node:assert/strict";
import test from "node:test";
import { deliverReferralNotice } from "../../supabase/functions/docked-auth-email/referral.mjs";
import { projectUrl } from "../../supabase/functions/docked-auth-email/mail.mjs";

const env = { DOCKED_GRAPH_REFERRAL_NOTICES:"true", SUPABASE_URL:projectUrl, SUPABASE_SERVICE_ROLE_KEY:"fixture",
  DOCKED_GRAPH_MAIL_ENABLED:"true", DOCKED_GRAPH_WORKER_READY:"true",DOCKED_GRAPH_RECIPIENT_MODE:"public-customers",
  DOCKED_GRAPH_PUBLIC_AUTH_READY:"true",DOCKED_GRAPH_PUBLIC_AUTH_UNTIL:"2099-01-01T00:00:00Z" };
function queue(award) {
  const actions=[], claims=[];
  const rpc=async(url, options)=>{
    assert.equal(url,projectUrl+"/rest/v1/rpc/docked_round_one_mail");
    const {p_action, p_claim}=JSON.parse(options.body);
    actions.push(p_action); claims.push(p_claim);
    return Response.json(p_action==="claim"?award:{state:p_action});
  };
  return {actions,claims,rpc};
}
const award={spin:"fixture",sport:"afl",qty:"3",email:"winner@docked.com.au"};
test("off and idle send zero notices",async()=>{
  const q=queue(null);
  assert.equal(await deliverReferralNotice({},q.rpc,assert.fail),"off");
  assert.equal(await deliverReferralNotice(env,q.rpc,assert.fail),"idle");
  assert.deepEqual(q.actions,["claim"]);
});
test("one awarded Standard pack sends the winner one private notice",async()=>{
  const q=queue(award);
  let sends=0;
  assert.equal(await deliverReferralNotice(env,q.rpc,async ([message])=>{
    sends++;
    assert.deepEqual(message.toRecipients,[{emailAddress:{address:award.email}}]);
    assert.match(message.body.content,/3-card AFL Standard pack/);
    assert.match(message.body.content,/sport=afl&packs=mine/);
  }),"accepted");
  assert.equal(sends,1);
  assert.deepEqual(q.actions,["claim","accepted"]);
  assert.equal(q.claims[0],q.claims[1]);
});
test("ambiguous send and invalid sport require review without retrying",async()=>{
  for(const sport of ["afl","nba"]) {
    const q=queue({...award,sport});
    let sends=0;
    await assert.rejects(deliverReferralNotice(env,q.rpc,async()=>{ sends++;throw Error("unknown"); }));
    assert.equal(sends,sport==="afl"?1:0);
    assert.deepEqual(q.actions,["claim","review"]);
  }
});
