import React, { useState, useMemo } from 'react';
import {
  Home,
  Power,
  CheckCircle2,
  Plus,
  Trash2,
  Loader2,
  Sparkles,
  MapPin,
  Layers,
  X,
  Lightbulb,
  Fan,
} from 'lucide-react';
import {
  RoomDefinition,
  loadRoomMap,
  saveRoomMap,
  formatDueBadge,
  daysUntilDue,
  isOverdue,
} from '@/lib/familyos';

interface Task {
  id: string;
  text: string;
  person: string;
  priority: string;
  category: string;
  room?: string;
  haEntityId?: string;
  dueEstimate?: string;
  dueDate?: number | null;
  completed: boolean;
  createdAt: number;
  completedAt?: number;
  steps?: string[];
  stepsCompleted?: boolean[];
  estimatedMinutes?: number;
  snoozedUntil?: number | null;
}

interface RoomMapViewProps {
  tasks: Task[];
  onCompleteTask: (taskId: string) => void;
  onAddTaskToRoom: (text: string, room: string, haEntityId?: string) => void;
  onTriggerHaDevice: (entityId: string) => Promise<{ ok: boolean; error?: string }>;
  haBusyId: string | null;
}

const ZONE_LABELS: Record<string, string> = {
  all: 'All Rooms',
  main: 'Main Floor',
  upstairs: 'Upstairs / Bedrooms',
  work: 'Work & Utility',
  outdoor: 'Outdoor',
  basement: 'Basement',
};

const DOMAIN_ICONS: Record<string, React.FC<{ className?: string }>> = {
  light: Lightbulb,
  fan: Fan,
  switch: Power,
  vacuum: Home,
  default: Power,
};

export const RoomMapView: React.FC<RoomMapViewProps> = ({
  tasks,
  onCompleteTask,
  onAddTaskToRoom,
  onTriggerHaDevice,
  haBusyId,
}) => {
  const [rooms, setRooms] = useState<RoomDefinition[]>(() => loadRoomMap());
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null);
  const [zoneFilter, setZoneFilter] = useState<string>('all');
  const [newChoreText, setNewChoreText] = useState('');
  const [newEntityId, setNewEntityId] = useState('');
  const [displayMode, setDisplayMode] = useState<'blueprint' | 'cards'>('blueprint');

  const selectedRoom = useMemo(
    () => rooms.find((r) => r.id === selectedRoomId) || null,
    [rooms, selectedRoomId]
  );

  const roomStats = useMemo(() => {
    const stats: Record<
      string,
      { total: number; overdue: number; today: number; tasks: Task[] }
    > = {};

    rooms.forEach((r) => {
      const roomTasks = tasks.filter(
        (t) => !t.completed && (t.room || '').trim().toLowerCase() === r.name.trim().toLowerCase()
      );
      const overdue = roomTasks.filter((t) => isOverdue(t)).length;
      const today = roomTasks.filter((t) => {
        if (t.dueDate) return daysUntilDue(t.dueDate) === 0;
        return t.dueEstimate === 'Today';
      }).length;

      stats[r.id] = {
        total: roomTasks.length,
        overdue,
        today,
        tasks: roomTasks,
      };
    });

    return stats;
  }, [rooms, tasks]);

  const filteredRooms = useMemo(() => {
    if (zoneFilter === 'all') return rooms;
    return rooms.filter((r) => (r.zone || 'main') === zoneFilter);
  }, [rooms, zoneFilter]);

  const handleAddChore = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRoom || !newChoreText.trim()) return;
    const defaultEntity = selectedRoom.haEntities && selectedRoom.haEntities.length > 0
      ? selectedRoom.haEntities[0]
      : undefined;
    onAddTaskToRoom(newChoreText.trim(), selectedRoom.name, defaultEntity);
    setNewChoreText('');
  };

  const handleAddEntity = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRoom || !newEntityId.trim()) return;
    const clean = newEntityId.trim().toLowerCase();
    if (!clean.includes('.')) return;

    const currentEntities = selectedRoom.haEntities || [];
    if (!currentEntities.includes(clean)) {
      const updatedRooms = rooms.map((r) =>
        r.id === selectedRoom.id ? { ...r, haEntities: [...currentEntities, clean] } : r
      );
      setRooms(updatedRooms);
      saveRoomMap(updatedRooms);
    }
    setNewEntityId('');
  };

  const handleRemoveEntity = (entityToRemove: string) => {
    if (!selectedRoom) return;
    const updatedEntities = (selectedRoom.haEntities || []).filter((e) => e !== entityToRemove);
    const updatedRooms = rooms.map((r) =>
      r.id === selectedRoom.id ? { ...r, haEntities: updatedEntities } : r
    );
    setRooms(updatedRooms);
    saveRoomMap(updatedRooms);
  };

  const getDomainIcon = (entityId: string) => {
    const domain = entityId.split('.')[0] || 'default';
    return DOMAIN_ICONS[domain] || DOMAIN_ICONS.default;
  };

  return (
    <div className="space-y-4">
      {/* Controls Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-surface-card border border-line-subtle rounded-2xl p-4 shadow-sm">
        <div>
          <div className="flex items-center gap-2">
            <Layers className="w-5 h-5 text-orange-300" />
            <h3 className="text-lg font-bold font-display text-ink-primary">Interactive Room Map & Automations</h3>
          </div>
          <p className="text-xs text-ink-muted mt-0.5">
            Tap any room or pin to view active chores, manage linked devices, and trigger automations.
          </p>
        </div>

        <div className="flex items-center gap-2 self-stretch sm:self-auto">
          {/* Sub-view switcher: Blueprint vs Cards */}
          <div className="flex items-center bg-surface-subtle border border-line-strong rounded-lg p-0.5">
            <button
              type="button"
              onClick={() => setDisplayMode('blueprint')}
              aria-pressed={displayMode === 'blueprint'}
              className={`min-h-8 px-2.5 py-1 text-xs rounded transition focus-ring ${
                displayMode === 'blueprint'
                  ? 'bg-orange-500 text-black font-bold'
                  : 'text-ink-muted hover:text-ink-primary font-medium'
              }`}
            >
              Floor Plan
            </button>
            <button
              type="button"
              onClick={() => setDisplayMode('cards')}
              aria-pressed={displayMode === 'cards'}
              className={`min-h-8 px-2.5 py-1 text-xs rounded transition focus-ring ${
                displayMode === 'cards'
                  ? 'bg-orange-500 text-black font-bold'
                  : 'text-ink-muted hover:text-ink-primary font-medium'
              }`}
            >
              Room Cards
            </button>
          </div>
        </div>
      </div>

      {/* Zone Filters */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 text-xs">
        {(['all', 'main', 'upstairs', 'work', 'basement', 'outdoor'] as const).map((z) => {
          const count = z === 'all' ? rooms.length : rooms.filter((r) => (r.zone || 'main') === z).length;
          if (z !== 'all' && count === 0) return null;
          return (
            <button
              key={z}
              onClick={() => setZoneFilter(z)}
              aria-pressed={zoneFilter === z}
              className={`min-h-9 px-3 py-1.5 rounded-lg whitespace-nowrap transition flex items-center gap-1.5 border focus-ring ${
                zoneFilter === z
                  ? 'bg-orange-500 border-orange-500 text-black font-bold shadow-sm'
                  : 'bg-surface-subtle border-line-subtle text-ink-secondary hover:text-ink-primary hover:bg-surface-elevated'
              }`}
            >
              <span>{ZONE_LABELS[z]}</span>
              <span className="opacity-70 text-[10px]">({count})</span>
            </button>
          );
        })}
      </div>

      {/* Main Map Content + Inspector Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left / Center: Map Canvas or Room Cards */}
        <div className={`${selectedRoom ? 'lg:col-span-7' : 'lg:col-span-12'} transition-all`}>
          {displayMode === 'blueprint' ? (
            /* Interactive Architectural Blueprint Floor Plan */
            <div className="bg-surface-subtle border-2 border-line-strong rounded-2xl p-5 shadow-md relative overflow-hidden min-h-[460px]">
              {/* Blueprint Grid pattern */}
              <div
                className="absolute inset-0 opacity-[0.12] dark:opacity-[0.07] pointer-events-none"
                style={{
                  backgroundImage:
                    'radial-gradient(circle at 1px 1px, #0ea5e9 1px, transparent 0)',
                  backgroundSize: '24px 24px',
                }}
              />

              <div className="relative z-10 flex items-center justify-between gap-2 pb-3 border-b border-line-subtle mb-4">
                <div className="flex items-center gap-2">
                  <span className="inline-block w-2.5 h-2.5 rounded-full bg-emerald-500 motion-safe:animate-pulse" />
                  <span className="text-xs font-mono uppercase tracking-wider text-ink-secondary">
                    Architectural Layout · Bear House
                  </span>
                </div>
                <span className="text-[11px] text-ink-muted">
                  Select a room to open controls
                </span>
              </div>

              {/* Floor Plan Blueprint Grid Layout */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 relative z-10">
                {filteredRooms.map((room) => {
                  const stat = roomStats[room.id] || { total: 0, overdue: 0, today: 0 };
                  const isSelected = selectedRoom?.id === room.id;
                  const hasEntities = (room.haEntities?.length ?? 0) > 0;
                  const firstEntity = room.haEntities?.[0];

                  return (
                    <div
                      key={room.id}
                      className={`group cursor-pointer rounded-xl p-3.5 border transition relative flex flex-col justify-between min-h-[110px] ${
                        isSelected
                          ? 'bg-surface-card border-orange-500 shadow-lg ring-2 ring-orange-500/30'
                          : 'bg-surface-card border-line-subtle hover:border-line-strong'
                      }`}
                    >
                      <button type="button" aria-label={room.name} aria-pressed={isSelected} className="absolute inset-0 rounded-[inherit] focus-ring" onClick={() => setSelectedRoomId(room.id)} />
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <MapPin
                              className={`w-3.5 h-3.5 flex-shrink-0 ${
                                isSelected
                                  ? 'text-orange-300'
                                  : stat.overdue > 0
                                  ? 'text-rose-300 motion-safe:animate-bounce'
                                  : 'text-ink-muted'
                              }`}
                            />
                            <span className="font-semibold text-sm text-ink-primary truncate">
                              {room.name}
                            </span>
                          </div>
                          {room.description && (
                            <p className="text-[11px] text-ink-muted truncate mt-0.5">
                              {room.description}
                            </p>
                          )}
                        </div>

                        {/* Chore count badge */}
                        {stat.total > 0 ? (
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
                              stat.overdue > 0
                                ? 'bg-rose-500 text-black motion-safe:animate-pulse'
                                : stat.today > 0
                                ? 'bg-amber-500 text-black'
                                : 'bg-surface-subtle text-ink-secondary border border-line-subtle'
                            }`}
                          >
                            {stat.total} chore{stat.total > 1 ? 's' : ''}
                          </span>
                        ) : (
                          <span className="text-[10px] bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 px-1.5 py-0.5 rounded flex items-center gap-0.5 shrink-0 font-medium">
                            <CheckCircle2 className="w-2.5 h-2.5" /> Clean
                          </span>
                        )}
                      </div>

                      {/* Bottom row: Device triggers and quick stats */}
                      <div className="flex items-center justify-between gap-2 mt-3 pt-2 border-t border-line-subtle">
                        <div className="flex items-center gap-1 text-[11px] text-ink-muted">
                          <Home className="w-3 h-3 text-sky-300" />
                          <span>{room.haEntities?.length || 0} HA dev</span>
                        </div>

                        {/* Quick Trigger Button for Primary HA Device */}
                        {hasEntities && firstEntity && (
                          <button
                            type="button"
                            onClick={async (e) => {
                              e.stopPropagation();
                              await onTriggerHaDevice(firstEntity);
                            }}
                            disabled={haBusyId === firstEntity}
                            title={`Trigger ${firstEntity}`}
                            className="relative z-10 min-h-9 bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-sky-300 text-[10px] font-medium px-2.5 py-1 rounded-md flex items-center gap-1 transition focus-ring"
                          >
                            {haBusyId === firstEntity ? (
                              <Loader2 className="w-2.5 h-2.5 motion-safe:animate-spin" />
                            ) : (
                              <Power className="w-2.5 h-2.5 text-emerald-300" />
                            )}
                            <span className="truncate max-w-[80px]">
                              {firstEntity.split('.')[1] || 'toggle'}
                            </span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            /* Responsive Room Cards Grid */
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
              {filteredRooms.map((room) => {
                const stat = roomStats[room.id] || { total: 0, overdue: 0, today: 0 };
                const isSelected = selectedRoom?.id === room.id;
                return (
                  <div role="button" tabIndex={0} aria-pressed={isSelected} onKeyDown={(event) => { if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); event.currentTarget.click(); } }}
                    key={room.id}
                    onClick={() => setSelectedRoomId(room.id)}
                    className={`cursor-pointer rounded-xl p-4 border transition focus-ring ${
                      isSelected
                        ? 'bg-surface-card border-orange-500 shadow-md ring-2 ring-orange-500/25'
                        : 'bg-surface-card border-line-subtle hover:border-line-strong'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-semibold text-ink-primary">{room.name}</div>
                      <span className="text-xs text-ink-muted capitalize">
                        {room.zone || 'main'}
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-xs mt-3 pt-2 border-t border-line-subtle">
                      <span className="text-ink-secondary">
                        {stat.total} chore{stat.total === 1 ? '' : 's'}
                      </span>
                      <span className="text-sky-300">
                        {room.haEntities?.length || 0} device{room.haEntities?.length === 1 ? '' : 's'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right / Side Panel: Selected Room Inspector */}
        {selectedRoom && (
          <div className="lg:col-span-5 bg-surface-card border border-line-strong rounded-2xl p-5 space-y-5 shadow-xl">
            {/* Header */}
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-line-subtle">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h4 className="text-xl font-bold font-display text-ink-primary">{selectedRoom.name}</h4>
                  <span className="text-[10px] uppercase font-semibold tracking-wider bg-orange-500/15 border border-orange-500/30 text-orange-300 px-2 py-0.5 rounded">
                    {selectedRoom.zone || 'main'}
                  </span>
                </div>
                {selectedRoom.description && (
                  <p className="text-xs text-ink-muted mt-1">{selectedRoom.description}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelectedRoomId(null)}
                className="min-h-8 min-w-8 inline-flex items-center justify-center text-ink-muted hover:text-ink-primary p-1 rounded-lg hover:bg-surface-subtle transition focus-ring"
                aria-label="Close room details"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Smart Home Automations Section */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <Home className="w-4 h-4 text-sky-300" />
                  <span className="text-sm font-semibold text-ink-primary">
                    Home Assistant Automations
                  </span>
                </div>
                <span className="text-xs text-ink-muted">
                  {selectedRoom.haEntities?.length || 0} linked
                </span>
              </div>

              {/* Linked Entities List */}
              <div className="space-y-2">
                {(!selectedRoom.haEntities || selectedRoom.haEntities.length === 0) ? (
                  <div className="text-xs text-ink-muted bg-surface-subtle/60 rounded-lg p-3 text-center border border-dashed border-line-strong">
                    No Home Assistant devices linked to {selectedRoom.name} yet.
                  </div>
                ) : (
                  selectedRoom.haEntities.map((ent) => {
                    const Icon = getDomainIcon(ent);
                    const isBusy = haBusyId === ent;

                    return (
                      <div
                        key={ent}
                        className="flex items-center justify-between gap-2 bg-surface-subtle border border-line-subtle rounded-lg p-2.5 hover:border-line-strong transition"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <div className="w-6 h-6 rounded-md bg-sky-500/15 border border-sky-500/30 flex items-center justify-center shrink-0">
                            <Icon className="w-3.5 h-3.5 text-sky-300" />
                          </div>
                          <span className="text-xs font-mono text-ink-primary truncate">{ent}</span>
                        </div>

                        <div className="flex items-center gap-1.5 flex-shrink-0">
                          <button
                            type="button"
                            onClick={() => onTriggerHaDevice(ent)}
                            disabled={isBusy}
                            title={`Trigger automation for ${ent}`}
                            className="min-h-8 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 px-2.5 py-1 rounded text-xs flex items-center gap-1.5 transition font-medium focus-ring"
                          >
                            {isBusy ? (
                              <Loader2 className="w-3 h-3 motion-safe:animate-spin" />
                            ) : (
                              <Power className="w-3 h-3 text-emerald-300" />
                            )}
                            <span>Toggle</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveEntity(ent)}
                            title="Unlink device"
                            aria-label={`Unlink ${ent}`}
                            className="min-h-8 min-w-8 inline-flex items-center justify-center rounded-lg text-ink-muted hover:text-rose-300 p-1 transition focus-ring"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Add HA Device Form */}
              <form onSubmit={handleAddEntity} className="flex gap-2">
                <input
                  type="text"
                  value={newEntityId}
                  onChange={(e) => setNewEntityId(e.target.value)}
                  placeholder="Link device e.g. light.living_room"
                  className="flex-1 bg-surface-subtle border border-line-strong rounded-lg px-3 py-1.5 text-xs text-ink-primary placeholder:text-ink-muted outline-none focus:border-sky-500 focus-ring"
                />
                <button
                  type="submit"
                  disabled={!newEntityId.trim() || !newEntityId.includes('.')}
                  className="min-h-9 bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-black px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1 transition shrink-0 focus-ring"
                >
                  <Plus className="w-3 h-3" /> Link
                </button>
              </form>
            </div>

            {/* Active Chores in Room Section */}
            <div className="space-y-3 pt-3 border-t border-line-subtle">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-orange-300" />
                  <span className="text-sm font-semibold text-ink-primary">Active Chores</span>
                </div>
                <span className="text-xs text-ink-muted">
                  {roomStats[selectedRoom.id]?.total || 0} active
                </span>
              </div>

              {/* Chore List */}
              <div className="space-y-2 max-h-[220px] overflow-y-auto pr-1">
                {(roomStats[selectedRoom.id]?.tasks || []).length === 0 ? (
                  <div className="text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-lg p-3 text-center flex items-center justify-center gap-2">
                    <Sparkles className="w-3.5 h-3.5 text-emerald-300" />
                    <span>All clear! No pending chores in {selectedRoom.name}.</span>
                  </div>
                ) : (
                  roomStats[selectedRoom.id].tasks.map((task) => {
                    const dueBadge = task.dueDate ? formatDueBadge(task.dueDate) : null;
                    return (
                      <div
                        key={task.id}
                        className="bg-surface-subtle border border-line-subtle rounded-lg p-2.5 flex items-start gap-2.5"
                      >
                        <button
                          type="button"
                          onClick={() => onCompleteTask(task.id)}
                          aria-label={`Complete ${task.text}`}
                          className="text-ink-muted hover:text-emerald-300 mt-0.5 shrink-0 focus-ring rounded"
                          title="Complete chore"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                        </button>
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-medium text-ink-primary break-words">{task.text}</p>
                          <div className="flex flex-wrap items-center gap-1 mt-1">
                            <span className="text-[9px] bg-surface-card border border-line-subtle text-ink-secondary px-1.5 py-0.5 rounded">
                              {task.person}
                            </span>
                            <span className="text-[9px] bg-orange-500/15 border border-orange-500/30 text-orange-300 px-1.5 py-0.5 rounded font-semibold">
                              {task.priority}
                            </span>
                            {dueBadge && (
                              <span className="text-[9px] bg-surface-card border border-line-subtle text-ink-secondary px-1.5 py-0.5 rounded">
                                {dueBadge.label}
                              </span>
                            )}
                            {task.haEntityId && (
                              <button
                                type="button"
                                onClick={() => onTriggerHaDevice(task.haEntityId!)}
                                className="text-[9px] bg-sky-500/15 border border-sky-500/35 text-sky-300 px-1.5 py-0.5 rounded flex items-center gap-0.5 hover:bg-sky-500/25 focus-ring"
                              >
                                <Power className="w-2 h-2 text-emerald-300" />
                                <span>{task.haEntityId}</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Quick Add Chore to Room */}
              <form onSubmit={handleAddChore} className="flex gap-2">
                <input
                  type="text"
                  value={newChoreText}
                  onChange={(e) => setNewChoreText(e.target.value)}
                  placeholder={`Add a chore in ${selectedRoom.name}...`}
                  className="flex-1 bg-surface-subtle border border-line-strong rounded-lg px-3 py-1.5 text-xs text-ink-primary placeholder:text-ink-muted outline-none focus:border-orange-500 focus-ring"
                />
                <button
                  type="submit"
                  disabled={!newChoreText.trim()}
                  className="min-h-9 bg-orange-500 hover:bg-orange-400 disabled:opacity-40 text-black px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1 transition shrink-0 focus-ring"
                >
                  <Plus className="w-3 h-3" /> Add
                </button>
              </form>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default RoomMapView;
