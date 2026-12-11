import { useId } from "react";
import { useUpiAccounts } from "../hooks/data";
import "../styles/payment-fields.css";

export function PaymentFields({method,account,onMethod,onAccount}:{
  method:string;account:string;onMethod:(value:string)=>void;onAccount:(value:string)=>void;
}) {
  const group = useId();
  const accounts = useUpiAccounts();
  return <>
    <fieldset className="payment-group">
      <legend>Payment method</legend>
      <div className="payment-options">{["cash","upi"].map(value =>
        <label className="payment-option" key={value}>
          <input type="radio" name={group + "-method"} required checked={method===value} onChange={() => onMethod(value)} />
          <span>{value==="cash" ? "Cash" : "UPI"}</span>
        </label>)}</div>
    </fieldset>
    {method==="upi" && <fieldset className="payment-group">
      <legend>UPI account</legend>
      {accounts.data?.length ? <div className="payment-options payment-accounts">
        {accounts.data.map(item => <label className="payment-option" key={item.id}>
          <input type="radio" name={group + "-account"} required checked={account===item.id} onChange={() => onAccount(item.id)} />
          <span>{item.name}</span>
        </label>)}
      </div> : null}
      {accounts.isPending && <p role="status" className="mute sm">Loading accounts…</p>}
      {accounts.error && <p role="alert" className="err">{accounts.error.message}</p>}
      {!accounts.isError && accounts.data?.length===0 && <p className="mute sm">Add an account in Settings → UPI accounts.</p>}
    </fieldset>}
  </>;
}
