// Dedicated login-manager origin and exact endpoint realms. Never log login records.
const SERVICE_NAMES=["chat","light","embedding","openalex","translator"];
const Vault = (() => {
  const origin="chrome://leafread";
  const realm=(kind,base)=>"LeafRead "+kind+" "+base;
  function lookup(kind,base) {
    const scope=realm(kind,base);
    return Services.logins.findLogins(origin,null,scope)
      .find(l=>l.username===kind && l.httpRealm===scope);
  }
  function restore() {
    const saved=profiles();
    for(const name of SERVICE_NAMES) {
      const p=saved[name];
      if (!p?.remember) continue;
      try {secrets[name]=lookup(name,p.base)?.password||"";}
      catch {secrets[name]="";}
    }
  }
  async function update(name,old,p,key) {
    if (!old?.remember && !p?.remember) return;
    try {
      if (p?.remember) {
        const existing=lookup(name,p.base);
        const info=Components.classes["@mozilla.org/login-manager/loginInfo;1"]
          .createInstance(Components.interfaces.nsILoginInfo);
        info.init(origin,null,realm(name,p.base),name,key,"","");
        if(existing) Services.logins.modifyLogin(existing,info);
        else await Services.logins.addLoginAsync(info);
        if(lookup(name,p.base)?.password!==key) throw Error();
      }
      if (old?.remember && (!p?.remember || old.base!==p.base)) {
        const prev=lookup(name,old.base);
        if(prev) Services.logins.removeLogin(prev);
      }
    } catch {throw Error("Zotero 凭据管理器操作失败，请检查是否已解锁。密钥未写入普通设置。");}
  }
  return {restore,update};
})();
