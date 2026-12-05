import { useState, useEffect } from 'react';
import { supabase } from '../../supabaseClient';

export default function VisualizarAltosGraus() {
  const [irmaosComGraus, setIrmaosComGraus] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filtroRito, setFiltroRito] = useState('');

  useEffect(() => {
    carregarIrmaosComGraus();
  }, []);

  const carregarIrmaosComGraus = async () => {
    setLoading(true);

    const { data: grausData } = await supabase
      .from('vida_maconica')
      .select(`
        *,
        irmao:irmaos(id, nome, cim),
        grau:graus_maconicos(*)
      `)
      .order('irmao_id');

    if (grausData) {
      const irmaosMap = {};
      
      grausData.forEach(item => {
        if (!irmaosMap[item.irmao_id]) {
          irmaosMap[item.irmao_id] = {
            irmao: item.irmao,
            graus: []
          };
        }
        irmaosMap[item.irmao_id].graus.push({
          ...item.grau,
          data_conquista: item.data_conquista,
          loja_conferente: item.loja_conferente,
          oriente_conferente: item.oriente_conferente,
          observacoes: item.observacoes,
          conquista_id: item.id
        });
      });

      Object.values(irmaosMap).forEach(irmaoData => {
        const grausPorRito = {};
        irmaoData.graus.forEach(grau => {
          if (!grausPorRito[grau.rito]) {
            grausPorRito[grau.rito] = [];
          }
          grausPorRito[grau.rito].push(grau);
        });

        Object.keys(grausPorRito).forEach(rito => {
          grausPorRito[rito].sort((a, b) => a.numero_grau - b.numero_grau);
        });

        irmaoData.grausPorRito = grausPorRito;
      });

      setIrmaosComGraus(Object.values(irmaosMap));
    }

    setLoading(false);
  };

  const irmaosFiltrados = filtroRito
    ? irmaosComGraus.filter(i => i.grausPorRito[filtroRito])
    : irmaosComGraus;

  const ritos = [...new Set(irmaosComGraus.flatMap(i => Object.keys(i.grausPorRito)))];

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-xl" style={{color:"var(--color-text-muted)"}}>Carregando...</div>
      </div>
    );
  }

  return (
    <div className="space-y-6" style={{background:"var(--color-bg)",minHeight:"100vh",padding:"0.75rem",overflowX:"hidden"}}>
      <div className="rounded-lg p-6 text-white" style={{background:"var(--color-accent)"}}>
        <h2 style={{fontSize:"1.75rem",fontWeight:"800",color:"#fff",margin:"0 0 0.25rem"}}>🔺 Altos Graus Maçônicos</h2>
        <p style={{color:"rgba(255,255,255,0.85)",fontSize:"0.9rem"}}>Irmãos com graus filosóficos conquistados</p>
      </div>

      <div className="rounded-lg shadow p-4" style={{background:"var(--color-surface)",border:"1px solid var(--color-border)"}}>
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex-1 min-w-[200px]">
            <label className="block text-sm font-medium mb-1" style={{color:"var(--color-text-muted)"}}>Filtrar por Rito</label>
            <select
              value={filtroRito}
              onChange={(e) => setFiltroRito(e.target.value)}
              style={{width:"100%",padding:"0.5rem 0.75rem",borderRadius:"var(--radius-lg)",background:"var(--color-surface-2)",color:"var(--color-text)",border:"1px solid var(--color-border)"}}
            >
              <option value="">Todos os Ritos</option>
              {ritos.map(rito => (
                <option key={rito} value={rito}>{rito}</option>
              ))}
            </select>
          </div>
          <div className="flex items-end">
            <div className="text-sm" style={{color:"var(--color-text-muted)"}}>
              <strong>{irmaosFiltrados.length}</strong> irmãos encontrados
            </div>
          </div>
        </div>
      </div>

      {irmaosFiltrados.length > 0 ? (
        <div className="grid grid-cols-1 gap-6">
          {irmaosFiltrados.map((irmaoData) => (
            <div key={irmaoData.irmao.id} className="rounded-lg border-l-4 overflow-hidden transition-opacity hover:opacity-90" style={{borderLeftColor:"var(--color-accent)",background:"var(--color-surface)",border:"1px solid var(--color-border)"}}>
              <div style={{padding:"1rem",background:"var(--color-surface-2)",borderBottom:"1px solid var(--color-border)"}}>
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-xl font-bold text-indigo-900" style={{color:"var(--color-text)"}}>{irmaoData.irmao.nome}</h3>
                    <p style={{fontSize:"0.82rem",color:"var(--color-text-muted)"}}>CIM: {irmaoData.irmao.cim}</p>
                  </div>
                  <div className="text-right">
                    <div style={{fontSize:"1.5rem",fontWeight:"800",color:"var(--color-accent)"}}>{irmaoData.graus.length + 3}</div>
                    <div style={{fontSize:"0.72rem",color:"var(--color-text-muted)",textAlign:"right",lineHeight:"1.5"}}>
                      {irmaoData.graus.length + 3 === 1 ? 'grau' : 'graus'}
                      <br />
                      <span>({irmaoData.graus.length} altos + 3 simbólicos)</span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="p-4 space-y-4">
                {Object.entries(irmaoData.grausPorRito).map(([rito, graus]) => (
                  <div key={rito} className="space-y-2">
                    <div className="flex items-center gap-2 mb-3">
                      <div style={{fontSize:"1rem",fontWeight:"700",color:"var(--color-text)"}}>{rito}</div>
                      <div style={{flex:1,height:"1px",background:"var(--color-border)"}}></div>
                      <div style={{fontSize:"0.78rem",color:"var(--color-text-muted)"}}>{graus.length} {graus.length === 1 ? 'grau' : 'graus'}</div>
                    </div>

                    <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill, minmax(250px, 1fr))",gap:"1rem"}}>
                      {graus.map((grau) => (
                        <div key={grau.conquista_id || grau.numero_grau} style={{background:"var(--color-surface)",border:"1px solid var(--color-border)",borderRadius:"var(--radius-xl)",boxShadow:"var(--shadow-md)",overflow:"hidden",display:"flex",flexDirection:"column"}}>
                          <div style={{background:"rgba(56,189,248,0.16)",borderBottom:"1px solid rgba(56,189,248,0.4)",padding:"0.55rem 0.8rem",textAlign:"center"}}>
                            <div style={{fontSize:"1rem",fontWeight:800,color:"var(--color-text)"}}>
                              {grau.numero_grau}º — {grau.nome_grau}
                            </div>
                          </div>

                          <div style={{display:"flex",justifyContent:"center",padding:"1rem 1rem 0.5rem"}}>
                            <div style={{width:150,height:150,background:"rgba(255,255,255,0.92)",borderRadius:"var(--radius-lg)",display:"flex",alignItems:"center",justifyContent:"center",padding:"0.5rem"}}>
                              {grau.imagem_url
                                ? <img src={grau.imagem_url} alt={grau.nome_grau} style={{maxWidth:"100%",maxHeight:"100%",objectFit:"contain"}} />
                                : <span style={{fontSize:"4rem"}}>🔺</span>}
                            </div>
                          </div>

                          <div style={{padding:"0.5rem 1rem 0.9rem",display:"grid",gap:"0.4rem",flex:1,textAlign:"center",alignContent:"start"}}>
                            {grau.data_conquista && (
                              <div style={{fontSize:"0.95rem",fontWeight:700,color:"#38bdf8"}}>
                                📅 {grau.data_conquista.split('-').reverse().join('/')}
                              </div>
                            )}
                            {grau.loja_conferente && (
                              <div style={{fontSize:"0.85rem",color:"var(--color-text)"}}>
                                <span style={{color:"var(--color-text-muted)"}}>Loja:</span> {grau.loja_conferente}
                              </div>
                            )}
                            {grau.oriente_conferente && (
                              <div style={{fontSize:"0.85rem",color:"var(--color-text)"}}>
                                <span style={{color:"var(--color-text-muted)"}}>Oriente:</span> {grau.oriente_conferente}
                              </div>
                            )}
                            {grau.observacoes && (
                              <div style={{marginTop:"0.3rem",padding:"0.5rem 0.65rem",background:"var(--color-surface-2)",border:"1px solid var(--color-border)",borderRadius:"var(--radius-md)",fontSize:"0.8rem",fontStyle:"italic",color:"var(--color-text-muted)",textAlign:"left"}}>
                                {grau.observacoes}
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="text-center py-16 rounded-lg border-2 border-dashed" style={{background:"var(--color-surface)",border:"1px solid var(--color-border)"}}>
          <div className="text-6xl mb-4">🔺</div>
          <p style={{fontSize:"1rem",fontWeight:"600",color:"var(--color-text)"}}>Nenhum irmão com graus filosóficos cadastrados</p>
          <p style={{fontSize:"0.85rem",color:"var(--color-text-muted)",marginTop:"0.5rem"}}>
            {filtroRito ? `Nenhum grau do rito ${filtroRito} encontrado` : 'Cadastre graus no perfil dos irmãos'}
          </p>
        </div>
      )}
    </div>
  );
}
