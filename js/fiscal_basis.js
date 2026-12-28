// Both builds use the same annual filing and the price feed of the active session.
function fiscalQuote(dart, ticker, price, cap) {
  const [fyDate, group, eps, equity] = dart.rows[ticker] || [];
  return {
    cap, fyDate, group, epsFy: eps,
    perFy: price > 0 && eps > 0 ? price / eps : null,
    pbrFy: cap > 0 && equity > 0 ? cap / equity : null
  };
}
