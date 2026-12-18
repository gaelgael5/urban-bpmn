/**
 * BPMN processes the text exports are tested on: the cases of
 * Ossie-studio's own tests, a reference process and hard labels.
 * Shared by the export tests (test/browser) and the PlantUML check
 * (test/plantuml).
 */

// ---------------------------------------------------------------------------
// The cases of Ossie-studio's own tests (test_cartographie_bpmn_export.py):
// the component must translate them to the same text.
// ---------------------------------------------------------------------------

const HEAD = '<?xml version="1.0" encoding="UTF-8"?>\n' +
  '<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" id="D1">\n';

export const bpmn = (body, extra = '') =>
  `${ HEAD }<process id="P1" name="Commande">\n${ body }\n</process>\n${ extra }</definitions>\n`;

export const EXCLUSIVE = bpmn(`
  <laneSet><lane id="L1" name="Vente"><flowNodeRef>S</flowNodeRef><flowNodeRef>T1</flowNodeRef>
    <flowNodeRef>G1</flowNodeRef><flowNodeRef>G2</flowNodeRef><flowNodeRef>E</flowNodeRef></lane>
  <lane id="L2" name="Stock"><flowNodeRef>T2</flowNodeRef><flowNodeRef>T3</flowNodeRef></lane>
  </laneSet>
  <startEvent id="S" name="Commande reçue"/>
  <userTask id="T1" name="Vérifier la commande"/>
  <exclusiveGateway id="G1" name="En stock ?"/>
  <serviceTask id="T2" name="Réserver"/>
  <task id="T3" name="Commander au fournisseur"/>
  <exclusiveGateway id="G2"/>
  <endEvent id="E" name="Fin"/>
  <sequenceFlow id="F1" sourceRef="S" targetRef="T1"/>
  <sequenceFlow id="F2" sourceRef="T1" targetRef="G1"/>
  <sequenceFlow id="F3" sourceRef="G1" targetRef="T2" name="oui"/>
  <sequenceFlow id="F4" sourceRef="G1" targetRef="T3">
    <conditionExpression>stock = 0</conditionExpression></sequenceFlow>
  <sequenceFlow id="F5" sourceRef="T2" targetRef="G2"/>
  <sequenceFlow id="F6" sourceRef="T3" targetRef="G2"/>
  <sequenceFlow id="F7" sourceRef="G2" targetRef="E"/>
`);

export const PARALLEL_AND_LOOP = bpmn(`
  <startEvent id="S"/>
  <task id="A" name="Saisir"/>
  <exclusiveGateway id="OK" name="Valide ?"/>
  <task id="FIX" name="Corriger"/>
  <parallelGateway id="PS"/>
  <task id="B" name="Facturer"/>
  <task id="C" name="Livrer"/>
  <parallelGateway id="PJ"/>
  <endEvent id="E"/>
  <boundaryEvent id="TIMER" attachedToRef="C" name="Délai"/>
  <sequenceFlow id="1" sourceRef="S" targetRef="A"/>
  <sequenceFlow id="2" sourceRef="A" targetRef="OK"/>
  <sequenceFlow id="3" sourceRef="OK" targetRef="PS" name="oui"/>
  <sequenceFlow id="4" sourceRef="OK" targetRef="FIX" name="non"/>
  <sequenceFlow id="5" sourceRef="FIX" targetRef="A"/>
  <sequenceFlow id="6" sourceRef="PS" targetRef="B"/>
  <sequenceFlow id="7" sourceRef="PS" targetRef="C"/>
  <sequenceFlow id="8" sourceRef="B" targetRef="PJ"/>
  <sequenceFlow id="9" sourceRef="C" targetRef="PJ"/>
  <sequenceFlow id="10" sourceRef="PJ" targetRef="E"/>
`, '<collaboration id="C1"><messageFlow id="M1" sourceRef="B" targetRef="C"/></collaboration>\n');

export const WHILE = bpmn(`
  <startEvent id="S"/>
  <exclusiveGateway id="W" name="Reste-t-il des lignes ?"/>
  <task id="L" name="Traiter une ligne"/>
  <endEvent id="E"/>
  <sequenceFlow id="1" sourceRef="S" targetRef="W"/>
  <sequenceFlow id="2" sourceRef="W" targetRef="L" name="oui"/>
  <sequenceFlow id="3" sourceRef="L" targetRef="W"/>
  <sequenceFlow id="4" sourceRef="W" targetRef="E" name="non"/>
`);

export const JUMP = bpmn(`
  <startEvent id="S"/><task id="A" name="A"/><exclusiveGateway id="G"/>
  <task id="B" name="B"/><task id="C" name="C"/><endEvent id="E"/>
  <sequenceFlow id="1" sourceRef="S" targetRef="A"/>
  <sequenceFlow id="2" sourceRef="A" targetRef="G"/>
  <sequenceFlow id="3" sourceRef="G" targetRef="B"/>
  <sequenceFlow id="4" sourceRef="G" targetRef="C"/>
  <sequenceFlow id="5" sourceRef="B" targetRef="E"/>
  <sequenceFlow id="6" sourceRef="C" targetRef="B"/>
`);

// The ticket's reference process: lanes, exclusive gateway with
// conditions, expanded sub-process, boundary event, data object.
export const REFERENCE = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="D_ref">
  <bpmn:process id="P_ref" name="Instruire une demande">
    <bpmn:laneSet>
      <bpmn:lane id="L_accueil" name="Accueil">
        <bpmn:flowNodeRef>S</bpmn:flowNodeRef><bpmn:flowNodeRef>T_saisir</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>G_complet</bpmn:flowNodeRef><bpmn:flowNodeRef>E_rejet</bpmn:flowNodeRef>
      </bpmn:lane>
      <bpmn:lane id="L_instruction" name="Instruction">
        <bpmn:flowNodeRef>SP_instruire</bpmn:flowNodeRef><bpmn:flowNodeRef>B_delai</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>T_relancer</bpmn:flowNodeRef><bpmn:flowNodeRef>E_fin</bpmn:flowNodeRef>
      </bpmn:lane>
    </bpmn:laneSet>
    <bpmn:startEvent id="S" name="Demande reçue"/>
    <bpmn:userTask id="T_saisir" name="Saisir la demande"/>
    <bpmn:exclusiveGateway id="G_complet" name="Dossier complet ?"/>
    <bpmn:subProcess id="SP_instruire" name="Instruire">
      <bpmn:startEvent id="SP_s"/><bpmn:task id="SP_t" name="Analyser"/><bpmn:endEvent id="SP_e"/>
      <bpmn:sequenceFlow id="SP_f1" sourceRef="SP_s" targetRef="SP_t"/>
      <bpmn:sequenceFlow id="SP_f2" sourceRef="SP_t" targetRef="SP_e"/>
    </bpmn:subProcess>
    <bpmn:boundaryEvent id="B_delai" name="15 jours" attachedToRef="SP_instruire"/>
    <bpmn:task id="T_relancer" name="Relancer"/>
    <bpmn:endEvent id="E_fin" name="Demande instruite"/>
    <bpmn:endEvent id="E_rejet" name="Demande rejetée"/>
    <bpmn:dataObjectReference id="D_dossier" name="Dossier" dataObjectRef="DO_dossier"/>
    <bpmn:dataObject id="DO_dossier"/>
    <bpmn:sequenceFlow id="F1" sourceRef="S" targetRef="T_saisir"/>
    <bpmn:sequenceFlow id="F2" sourceRef="T_saisir" targetRef="G_complet"/>
    <bpmn:sequenceFlow id="F3" sourceRef="G_complet" targetRef="SP_instruire" name="oui">
      <bpmn:conditionExpression>complet = vrai</bpmn:conditionExpression>
    </bpmn:sequenceFlow>
    <bpmn:sequenceFlow id="F4" sourceRef="G_complet" targetRef="E_rejet">
      <bpmn:conditionExpression>complet = faux</bpmn:conditionExpression>
    </bpmn:sequenceFlow>
    <bpmn:sequenceFlow id="F5" sourceRef="SP_instruire" targetRef="E_fin"/>
    <bpmn:sequenceFlow id="F6" sourceRef="B_delai" targetRef="T_relancer"/>
    <bpmn:sequenceFlow id="F7" sourceRef="T_relancer" targetRef="E_fin"/>
  </bpmn:process>
</bpmn:definitions>
`;

// labels that are hard on both syntaxes
export const TRICKY = bpmn(`
  <startEvent id="S" name="Début « spécial »"/>
  <task id="T" name='Valider "le" [devis]
    — étape (2); très #urgent'/>
  <exclusiveGateway id="G" name="Montant > 1 000 € ?"/>
  <endEvent id="E1" name="Fin [ok]"/>
  <endEvent id="E2" name='Fin "refus"'/>
  <sequenceFlow id="1" sourceRef="S" targetRef="T"/>
  <sequenceFlow id="2" sourceRef="T" targetRef="G"/>
  <sequenceFlow id="3" sourceRef="G" targetRef="E1" name='oui (> 1 000 "€")'/>
  <sequenceFlow id="4" sourceRef="G" targetRef="E2" name="non; voir [annexe]"/>
`);
