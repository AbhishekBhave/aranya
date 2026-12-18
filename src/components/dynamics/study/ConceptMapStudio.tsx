import React, { useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Eye,
  EyeOff,
  GitFork,
  Link2,
  Loader2,
  PenLine,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  extractCoreConceptsFromMarkdown,
  type StudyNoteSource,
} from '../../../lib/activeRecallEngine';
import { evaluateStudyAttempt, type ConceptMapEvaluationDto } from '../../../lib/api';
import type { StudyAttemptSummary } from '../../../types/aranya';
import { TACTILE_TAP } from '../../MotionPrimitives';
import { RichMarkdown } from '../../RichMarkdown';

interface MapNode {
  id: string;
  label: string;
  x: number;
  y: number;
  addedAsRedPen?: boolean;
}

interface MapEdge {
  id: string;
  fromId: string;
  toId: string;
  relation: string;
  addedAsRedPen?: boolean;
}

interface ConceptMapStudioProps {
  sources: StudyNoteSource[];
  onRecordAttempt?: (attempt: Omit<StudyAttemptSummary, 'id' | 'completedAtIso'>) => Promise<void>;
}

export function ConceptMapStudio({ sources, onRecordAttempt }: ConceptMapStudioProps) {
  const W = 920;
  const H = 480;
  const svgRef = useRef<SVGSVGElement | null>(null);
  const startedAtRef = useRef<number>(Date.now());

  const [nodes, setNodes] = useState<MapNode[]>(() => [
    {
      id: 'node-root',
      label: sources[0]?.title || 'Central Topic',
      x: W / 2,
      y: H / 2,
    },
  ]);
  const [edges, setEdges] = useState<MapEdge[]>([]);
  const [newNodeLabel, setNewNodeLabel] = useState('');
  const [linkingFromId, setLinkingFromId] = useState<string | null>(null);
  const [relationDraft, setRelationDraft] = useState('relates to');
  const [draggingNodeId, setDraggingNodeId] = useState<string | null>(null);
  const [showCompareSource, setShowCompareSource] = useState(false);
  const [audit, setAudit] = useState<ConceptMapEvaluationDto | null>(null);
  const [auditing, setAuditing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const combinedSourceMarkdown = useMemo(
    () => sources.map((s) => `# ${s.title}\n\n${s.content}`).join('\n\n'),
    [sources]
  );

  // Instant local missing-node check
  const localMissingAnchors = useMemo(() => {
    const anchors = extractCoreConceptsFromMarkdown(combinedSourceMarkdown, 18);
    const existingLower = nodes.map((n) => n.label.toLowerCase());
    return anchors.filter(
      (a) =>
        !existingLower.some(
          (ex) => ex.includes(a.toLowerCase()) || a.toLowerCase().includes(ex)
        )
    );
  }, [combinedSourceMarkdown, nodes]);

  const toSvgCoords = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return { x: W / 2, y: H / 2 };
    const rect = svg.getBoundingClientRect();
    return {
      x: Math.max(70, Math.min(W - 70, ((clientX - rect.left) / Math.max(1, rect.width)) * W)),
      y: Math.max(36, Math.min(H - 36, ((clientY - rect.top) / Math.max(1, rect.height)) * H)),
    };
  };

  const addNode = (label: string, x?: number, y?: number, redPen = false) => {
    const clean = label.trim().slice(0, 48);
    if (!clean) return;
    const angle = nodes.length * 1.15;
    const px = x ?? Math.max(90, Math.min(W - 90, W / 2 + Math.cos(angle) * 190));
    const py = y ?? Math.max(48, Math.min(H - 48, H / 2 + Math.sin(angle) * 135));
    const id = `n-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setNodes((prev) => [...prev, { id, label: clean, x: px, y: py, addedAsRedPen: redPen }]);
  };

  const handleRunGeminiMapAudit = async () => {
    if (auditing || nodes.length === 0) return;
    setAuditing(true);
    setError(null);
    try {
      const nodeMap = new Map(nodes.map((n) => [n.id, n.label]));
      const res = await evaluateStudyAttempt<ConceptMapEvaluationDto>({
        mode: 'concept-map',
        sources: sources.map((s) => ({ title: s.title, content: s.content })),
        payload: {
          nodes: nodes.map((n) => ({ label: n.label })),
          edges: edges.map((e) => ({
            from: nodeMap.get(e.fromId) || e.fromId,
            to: nodeMap.get(e.toId) || e.toId,
            label: e.relation,
          })),
        },
      });
      setAudit(res);
      setShowCompareSource(true);
      const durationMins = Math.max(1, Math.round((Date.now() - startedAtRef.current) / 60000));
      void onRecordAttempt?.({
        method: 'concept-map',
        scorePct: Math.max(0, Math.min(100, Math.round(res.completenessPct))),
        durationMins,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not audit concept map.');
    } finally {
      setAuditing(false);
    }
  };

  const handleDropMissingInRedInk = () => {
    const missing = (audit?.missingNodes.length ? audit.missingNodes : localMissingAnchors).slice(
      0,
      5
    );
    missing.forEach((label, idx) => {
      const a = (idx / Math.max(1, missing.length)) * Math.PI * 2;
      addNode(label, W / 2 + Math.cos(a) * 260, H / 2 + Math.sin(a) * 165, true);
    });
  };

  const nodeMap = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  return (
    <div className="space-y-5">
      {/* Top Concept Map Bar */}
      <div className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-2xl p-5 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="px-2.5 py-0.5 rounded-full bg-[#E5EFE9] text-[#2D4A3E] font-semibold">
              Method · Concept Mapping from Memory
            </span>
            <span className="text-[#5E635C]">
              Double-click the board (or add below) to place concepts from memory · Click <strong>Link</strong> between two nodes to connect them
            </span>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!newNodeLabel.trim()) return;
              addNode(newNodeLabel);
              setNewNodeLabel('');
            }}
            className="flex flex-wrap items-center gap-2 pt-1.5"
          >
            <input
              type="text"
              value={newNodeLabel}
              onChange={(e) => setNewNodeLabel(e.target.value)}
              placeholder="Add concept node (e.g. Hash Table, Queue Buckets, O(1))…"
              className="px-3 py-1.5 text-xs bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg w-68 focus:outline-none focus:border-[#2D4A3E]"
            />
            <button
              type="submit"
              disabled={!newNodeLabel.trim()}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-lg disabled:opacity-45"
            >
              <Plus className="w-3.5 h-3.5" />
              Drop Node
            </button>

            <div className="flex items-center gap-1.5 pl-2 border-l border-[#E2DBD0] text-xs">
              <span className="text-[#5E635C]">Edge label:</span>
              <input
                type="text"
                value={relationDraft}
                onChange={(e) => setRelationDraft(e.target.value)}
                placeholder="e.g. hashes via"
                className="px-2.5 py-1 text-xs bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg w-36"
              />
            </div>
          </form>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <motion.button
            type="button"
            whileTap={TACTILE_TAP}
            disabled={auditing}
            onClick={() => void handleRunGeminiMapAudit()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#2D4A3E] bg-[#E5EFE9] hover:bg-[#D5E6DC] rounded-xl disabled:opacity-55"
          >
            {auditing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            {auditing ? 'Auditing Links…' : 'Audit Missing Links (Gemini)'}
          </motion.button>

          <button
            type="button"
            onClick={() => setShowCompareSource((s) => !s)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#1E221F] bg-[#F7F4EC] border border-[#E2DBD0] hover:bg-[#EFEAE0] rounded-xl"
          >
            {showCompareSource ? (
              <>
                <EyeOff className="w-3.5 h-3.5" /> Hide Notes
              </>
            ) : (
              <>
                <Eye className="w-3.5 h-3.5" /> Compare Notes
              </>
            )}
          </button>
        </div>
      </div>

      {error && (
        <div className="px-4 py-2.5 text-xs text-[#B03A3A] bg-[#F6E9E4] border border-[#E2DBD0] rounded-xl">
          {error}
        </div>
      )}

      {linkingFromId && (
        <div className="px-4 py-2 bg-[#E5EFE9] border border-[#2D4A3E]/30 rounded-xl flex items-center justify-between text-xs text-[#223A30]">
          <span>
            Click any target concept node on the canvas to connect{' '}
            <strong>&ldquo;{nodeMap.get(linkingFromId)?.label}&rdquo;</strong> —{' '}
            <em>({relationDraft || 'relates to'})</em> →
          </span>
          <button
            type="button"
            onClick={() => setLinkingFromId(null)}
            className="underline font-medium"
          >
            Cancel Link
          </button>
        </div>
      )}

      {/* Main Concept Map Canvas (+ Optional Split Source Comparison) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div
          className={`${
            showCompareSource ? 'xl:col-span-7' : 'xl:col-span-12'
          } bg-[#FFFDF9] border border-[#E2DBD0] rounded-2xl p-3 overflow-hidden shadow-[0_6px_24px_rgba(30,34,31,0.04)]`}
        >
          <svg
            ref={svgRef}
            viewBox={`0 0 ${W} ${H}`}
            onDoubleClick={(e) => {
              const pt = toSvgCoords(e.clientX, e.clientY);
              const label = newNodeLabel.trim() || `Concept ${nodes.length + 1}`;
              addNode(label, pt.x, pt.y);
              if (newNodeLabel.trim()) setNewNodeLabel('');
            }}
            onPointerMove={(e) => {
              if (!draggingNodeId) return;
              const pt = toSvgCoords(e.clientX, e.clientY);
              setNodes((prev) =>
                prev.map((n) => (n.id === draggingNodeId ? { ...n, x: pt.x, y: pt.y } : n))
              );
            }}
            onPointerUp={() => setDraggingNodeId(null)}
            onPointerLeave={() => setDraggingNodeId(null)}
            className="w-full h-[54vh] min-h-[400px] bg-[#FAF8F2] rounded-xl select-none touch-none cursor-crosshair"
          >
            <defs>
              <marker
                id="map-arrow"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#2D4A3E" />
              </marker>
            </defs>

            {/* Directed Concept Relationship Edges */}
            {edges.map((ed) => {
              const from = nodeMap.get(ed.fromId);
              const to = nodeMap.get(ed.toId);
              if (!from || !to) return null;
              const midX = (from.x + to.x) / 2;
              const midY = (from.y + to.y) / 2 - 18;

              return (
                <g key={ed.id}>
                  <path
                    d={`M ${from.x} ${from.y} Q ${midX} ${midY}, ${to.x} ${to.y}`}
                    fill="none"
                    stroke={ed.addedAsRedPen ? '#A84B2F' : '#2D4A3E'}
                    strokeWidth="2"
                    strokeDasharray={ed.addedAsRedPen ? '5 4' : undefined}
                    markerEnd="url(#map-arrow)"
                  />
                  <g
                    transform={`translate(${midX}, ${midY + 6})`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setEdges((prev) => prev.filter((x) => x.id !== ed.id));
                    }}
                    className="cursor-pointer"
                  >
                    <title>Click relationship badge to delete edge</title>
                    <rect
                      x="-44"
                      y="-10"
                      width="88"
                      height="19"
                      rx="6"
                      fill="#FFFDF9"
                      stroke="#E2DBD0"
                    />
                    <text
                      textAnchor="middle"
                      dominantBaseline="middle"
                      className="text-[9.5px] fill-[#5E635C] font-medium"
                    >
                      {ed.relation.slice(0, 16)}
                    </text>
                  </g>
                </g>
              );
            })}

            {/* Draggable Concept Nodes */}
            {nodes.map((node) => {
              const isLinkSource = linkingFromId === node.id;
              const boxW = Math.max(108, Math.min(200, node.label.length * 7.4 + 34));

              return (
                <g
                  key={node.id}
                  transform={`translate(${node.x}, ${node.y})`}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    if (linkingFromId && linkingFromId !== node.id) {
                      const edgeId = `e-${Date.now()}`;
                      setEdges((prev) => [
                        ...prev,
                        {
                          id: edgeId,
                          fromId: linkingFromId,
                          toId: node.id,
                          relation: relationDraft.trim() || 'relates to',
                        },
                      ]);
                      setLinkingFromId(null);
                      return;
                    }
                    setDraggingNodeId(node.id);
                  }}
                  className="cursor-grab active:cursor-grabbing"
                >
                  <rect
                    x={-boxW / 2}
                    y="-20"
                    width={boxW}
                    height="40"
                    rx="11"
                    fill={
                      isLinkSource
                        ? '#E5EFE9'
                        : node.addedAsRedPen
                          ? '#F6E9E4'
                          : '#FFFDF9'
                    }
                    stroke={
                      isLinkSource
                        ? '#2D4A3E'
                        : node.addedAsRedPen
                          ? '#A84B2F'
                          : '#2D4A3E'
                    }
                    strokeWidth={isLinkSource ? '2.4' : '1.6'}
                    strokeDasharray={node.addedAsRedPen ? '4 3' : undefined}
                  />
                  <text
                    y="-1"
                    textAnchor="middle"
                    dominantBaseline="middle"
                    className={`text-[11.5px] font-semibold pointer-events-none ${
                      node.addedAsRedPen ? 'fill-[#A84B2F]' : 'fill-[#1E221F]'
                    }`}
                  >
                    {node.label.length > 25 ? `${node.label.slice(0, 24)}…` : node.label}
                  </text>

                  {/* Node Quick Actions: Start Link & Delete */}
                  <g
                    transform={`translate(${boxW / 2 - 14}, -20)`}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      setLinkingFromId((cur) => (cur === node.id ? null : node.id));
                    }}
                    className="cursor-pointer"
                  >
                    <title>Connect arrow from this concept to another node</title>
                    <circle r="9" fill="#2D4A3E" />
                    <text
                      textAnchor="middle"
                      dominantBaseline="central"
                      className="text-[10px] fill-[#FFFDF9] font-bold pointer-events-none"
                    >
                      →
                    </text>
                  </g>

                  {nodes.length > 1 && (
                    <g
                      transform={`translate(${-boxW / 2 + 10}, -20)`}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        setNodes((prev) => prev.filter((x) => x.id !== node.id));
                        setEdges((prev) =>
                          prev.filter((ed) => ed.fromId !== node.id && ed.toId !== node.id)
                        );
                      }}
                      className="cursor-pointer"
                    >
                      <title>Remove node</title>
                      <circle r="8" fill="#EFEAE0" stroke="#D5CEC2" />
                      <text
                        textAnchor="middle"
                        dominantBaseline="central"
                        className="text-[9px] fill-[#5E635C] pointer-events-none"
                      >
                        ×
                      </text>
                    </g>
                  )}
                </g>
              );
            })}
          </svg>

          <div className="flex items-center justify-between px-2 pt-2 text-[11px] text-[#5E635C]">
            <span className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1">
                <GitFork className="w-3 h-3 text-[#2D4A3E]" /> {nodes.length} nodes
              </span>
              <span className="inline-flex items-center gap-1">
                <Link2 className="w-3 h-3 text-[#2D4A3E]" /> {edges.length} links
              </span>
            </span>
            <button
              type="button"
              onClick={() => {
                setNodes([
                  {
                    id: 'node-root',
                    label: sources[0]?.title || 'Central Topic',
                    x: W / 2,
                    y: H / 2,
                  },
                ]);
                setEdges([]);
                setAudit(null);
              }}
              className="inline-flex items-center gap-1 text-[#5E635C] hover:text-[#B03A3A]"
            >
              <Trash2 className="w-3 h-3" /> Reset Board
            </button>
          </div>
        </div>

        {/* Right Comparison & Missing-Link Red-Pen Panel */}
        {showCompareSource && (
          <div className="xl:col-span-5 space-y-4">
            <div className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[#A84B2F]">
                  Missing Concepts &amp; Links Audit
                </p>
                {((audit?.missingNodes.length ?? 0) > 0 || localMissingAnchors.length > 0) && (
                  <motion.button
                    type="button"
                    whileTap={TACTILE_TAP}
                    onClick={handleDropMissingInRedInk}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#A84B2F] bg-[#F6E9E4] hover:bg-[#EDD8CE] rounded-lg"
                  >
                    <PenLine className="w-3 h-3" />
                    + Drop Missing in Red Ink
                  </motion.button>
                )}
              </div>

              {audit ? (
                <div className="space-y-2.5 text-xs">
                  <p className="text-[#5E635C]">
                    Map completeness:{' '}
                    <strong className="text-[#2D4A3E] tabular-nums-mono">
                      {audit.completenessPct}%
                    </strong>
                  </p>
                  {audit.missingNodes.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {audit.missingNodes.map((mn) => (
                        <span
                          key={mn}
                          className="px-2 py-0.5 rounded bg-[#F6E9E4] text-[#A84B2F] font-mono text-[11px]"
                        >
                          + {mn}
                        </span>
                      ))}
                    </div>
                  )}
                  {audit.missingConnections.length > 0 && (
                    <div className="space-y-1 pt-1 border-t border-[#EFEAE0]">
                      <p className="font-medium text-[#1E221F]">Suggested Missing Arrows:</p>
                      <ul className="list-disc pl-4 space-y-1 text-[#5E635C]">
                        {audit.missingConnections.map((mc, idx) => (
                          <li key={idx}>
                            <strong className="text-[#1E221F]">{mc.from}</strong> →{' '}
                            <em>{mc.relation}</em> →{' '}
                            <strong className="text-[#1E221F]">{mc.to}</strong>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-2 text-xs">
                  <p className="text-[#5E635C]">
                    Key note anchors not yet on your map ({localMissingAnchors.length}):
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {localMissingAnchors.slice(0, 12).map((a) => (
                      <button
                        key={a}
                        type="button"
                        onClick={() => addNode(a, undefined, undefined, true)}
                        className="px-2 py-0.5 rounded bg-[#F6E9E4] hover:bg-[#EDD8CE] text-[#A84B2F] font-mono text-[11px]"
                      >
                        + {a}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="bg-[#FAF6EE] border border-[#DFD7C8] rounded-2xl p-5 max-h-[38vh] overflow-y-auto space-y-2">
              <p className="text-xs font-semibold text-[#2D4A3E]">Source Notes Comparison</p>
              <RichMarkdown className="text-xs text-[#1E221F]">
                {combinedSourceMarkdown}
              </RichMarkdown>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
