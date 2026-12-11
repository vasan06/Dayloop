import { useUpiAccounts } from "../hooks/data";

export function PaymentFields({method,account,onMethod,onAccount}:{
  method:string;account:string;onMethod:(value:string)=>void;onAccount:(value:string)=>void;
}) {
  const accounts = useUpiAccounts();
  return <>
    <fieldset><legend>Payment method</legend>{["cash","upi"].map(value=>
      <label key={value}><input type="radio" name="payment" required checked={method===value} onChange={()=>onMethod(value)}/>
        {value==="cash" ? "Cash" : "UPI"}</label>)}</fieldset>
    {method==="upi" && <label className="field">UPI account
      <select required value={accounts.data?.some(a=>a.id===account) ? account : ""} onChange={e=>onAccount(e.target.value)}>
        <option value="">Choose an account</option>
        {accounts.data?.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}
      </select>{accounts.error?.message || (!accounts.isLoading && !accounts.data?.length && "Add an account in Finance settings.")}
    </label>}
  </>;
}
