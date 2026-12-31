import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

const RAISE_FLAG = GLib.build_filenamev([GLib.get_user_runtime_dir(), 'raise-waydroid']);
const DRAG_THRESHOLD_PX = 8;
const RETURN_DELAY_MS = 4000;
const WATCHDOG_INTERVAL_MS = 1500;
const RAISE_RETRY_MS = 200;
const RAISE_MAX_ATTEMPTS = 15;

export default class KioskTopbarExtension extends Extension {
    enable() {
        this._signals = [];
        this._wmSignals = [];
        this._pillBox = null;
        this._monitor = null;
        this._monitorId = null;
        this._panelShowId = null;
        this._returnTimerId = null;
        this._raiseTimerId = null;
        this._watchdogId = null;
        this._grab = null;
        this._unredirectDisabled = null;
        this._lastPillLog = null;

        try {
            if (typeof global.compositor?.disable_unredirect === 'function') {
                global.compositor.disable_unredirect();
                this._unredirectDisabled = 'compositor';
            } else if (typeof Meta.disable_unredirect_for_display === 'function') {
                Meta.disable_unredirect_for_display(global.display);
                this._unredirectDisabled = 'legacy';
            } else {
                this._unredirectDisabled = 'unavailable';
            }
        } catch (e) {
            this._unredirectDisabled = 'error';
            console.log('[kiosk-topbar] disable_unredirect failed:', e);
        }

        Main.layoutManager.removeChrome(Main.layoutManager.panelBox);
        Main.layoutManager.addChrome(Main.layoutManager.panelBox, {
            affectsStruts: false,
            trackFullscreen: true,
        });
        Main.layoutManager.panelBox.set_height(0);
        Main.layoutManager.panelBox.hide();
        this._panelShowId = Main.layoutManager.panelBox.connect('show', () => {
            Main.layoutManager.panelBox.set_height(0);
            Main.layoutManager.panelBox.hide();
        });
        Main.layoutManager._queueUpdateRegions?.();

        for (const actor of global.get_window_actors()) {
            const win = actor.meta_window;
            if (win && win.get_maximized() === Meta.MaximizeFlags.BOTH) {
                win.unmaximize(Meta.MaximizeFlags.BOTH);
                win.maximize(Meta.MaximizeFlags.BOTH);
            }
        }

        this._createPills();

        const scheduleSync = () => {
            GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
                this._syncPills();
                return GLib.SOURCE_REMOVE;
            });
        };

        this._signals.push(global.display.connect('notify::focus-window', () => this._syncPills()));
        this._signals.push(global.display.connect('restacked', () => this._syncPills()));
        this._signals.push(global.display.connect('window-created', () => scheduleSync()));
        try {
            this._signals.push(global.display.connect('in-fullscreen-changed', () => this._syncPills()));
        } catch (e) {
            console.log('[kiosk-topbar] in-fullscreen-changed connect failed:', e);
        }
        this._wmSignals.push(global.window_manager.connect('size-changed', () => scheduleSync()));
        this._wmSignals.push(global.window_manager.connect('map', () => scheduleSync()));

        this._watchdogId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, WATCHDOG_INTERVAL_MS, () => {
            this._syncPills();
            return GLib.SOURCE_CONTINUE;
        });

        this._syncPills();

        const file = Gio.File.new_for_path(RAISE_FLAG);
        this._monitor = file.monitor_file(Gio.FileMonitorFlags.NONE, null);
        this._monitorId = this._monitor.connect('changed', (_m, _f, _o, eventType) => {
            if (
                eventType === Gio.FileMonitorEvent.CREATED ||
                eventType === Gio.FileMonitorEvent.CHANGES_DONE_HINT ||
                eventType === Gio.FileMonitorEvent.ATTRIBUTE_CHANGED
            ) {
                this._startRaiseLoop();
            }
        });
    }

    _getHomePosition() {
        const monitor = Main.layoutManager.primaryMonitor;
        return {
            x: monitor ? monitor.x + Math.round((monitor.width - 240) / 2) : 550,
            y: monitor ? monitor.y + 10 : 10,
        };
    }

    _clearReturnTimer() {
        if (this._returnTimerId) {
            GLib.source_remove(this._returnTimerId);
            this._returnTimerId = null;
        }
    }

    _clearRaiseTimer() {
        if (this._raiseTimerId) {
            GLib.source_remove(this._raiseTimerId);
            this._raiseTimerId = null;
        }
    }

    _dismissGrab() {
        if (this._grab) {
            this._grab.dismiss();
            this._grab = null;
        }
    }

    _scheduleReturn() {
        this._clearReturnTimer();
        this._returnTimerId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, RETURN_DELAY_MS, () => {
            this._returnTimerId = null;
            if (this._pillBox) {
                const {x, y} = this._getHomePosition();
                this._pillBox.ease({
                    x,
                    y,
                    duration: 350,
                    mode: Clutter.AnimationMode.EASE_OUT_QUAD,
                });
            }
            return GLib.SOURCE_REMOVE;
        });
    }

    _toggleKeyboard() {
        if (Main.keyboard.visible) {
            Main.keyboard.close();
        } else {
            Main.keyboard.open(Main.layoutManager.primaryIndex);
        }
    }

    _isOpenSkyLight(win) {
        if (!win) return false;
        const cls = (win.get_wm_class() || '').toLowerCase();
        const appId = (win.get_gtk_application_id?.() || '').toLowerCase();
        const title = (win.get_title() || '').toLowerCase();
        if (cls.includes('openskylight') || appId.includes('openskylight')) return true;
        if (cls.includes('electron') && title.includes('openskylight')) return true;
        return false;
    }

    _isExternalApp(win) {
        if (!win) return false;
        if (win.is_override_redirect?.()) return false;
        const wtype = win.get_window_type?.();
        const allowedTypes = [
            Meta.WindowType.NORMAL,
            Meta.WindowType.DIALOG,
            Meta.WindowType.MODAL_DIALOG,
            Meta.WindowType.UTILITY,
        ];
        if (wtype !== undefined && !allowedTypes.includes(wtype)) return false;
        return !this._isOpenSkyLight(win);
    }

    _getActiveExternalWindow() {
        const focused = global.display.focus_window;
        if (this._isOpenSkyLight(focused)) return null;
        if (this._isExternalApp(focused)) return focused;

        // Transient null focus (e.g. fullscreen switch, popup, OSK open):
        // scan stacking order from topmost downward.
        const windows = global.get_window_actors().map(a => a.meta_window).filter(Boolean);
        const stacked = global.display.sort_windows_by_stacking(windows);
        for (let i = stacked.length - 1; i >= 0; i--) {
            const w = stacked[i];
            if (w.minimized || w.is_hidden?.()) continue;
            if (this._isOpenSkyLight(w)) return null;
            if (this._isExternalApp(w)) return w;
        }
        return null;
    }

    _readRaiseTarget() {
        let target = 'waydroid';
        try {
            const [ok, bytes] = GLib.file_get_contents(RAISE_FLAG);
            if (ok) {
                const txt = new TextDecoder().decode(bytes).trim().toLowerCase();
                if (txt) target = txt;
            }
        } catch (_e) {
            // default to waydroid
        }
        return target;
    }

    _tryRaiseOnce(target) {
        const windows = global.get_window_actors().map(a => a.meta_window).filter(Boolean);
        const matches = [];
        for (const w of windows) {
            if (this._isOpenSkyLight(w)) continue;
            const cls = (w.get_wm_class() || '').toLowerCase();
            const instance = (w.get_wm_class_instance?.() || '').toLowerCase();
            const appId = (w.get_gtk_application_id?.() || '').toLowerCase();
            const title = (w.get_title() || '').toLowerCase();
            if (
                cls.includes(target) ||
                instance.includes(target) ||
                appId.includes(target) ||
                title.includes(target) ||
                (target === 'openbubbles' && cls.includes('java-lang-thread'))
            ) {
                matches.push(w);
            }
        }
        if (matches.length === 0) return false;
        const win = matches[matches.length - 1];
        win.unminimize();
        try {
            win.make_fullscreen();
        } catch (_e) {
            // some dialogs refuse fullscreen
        }
        win.activate(global.get_current_time());
        this._syncPills();
        return true;
    }

    _startRaiseLoop() {
        this._clearRaiseTimer();
        const target = this._readRaiseTarget();
        let attempts = 0;

        this._raiseTimerId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, RAISE_RETRY_MS, () => {
            attempts++;
            if (this._tryRaiseOnce(target) || attempts >= RAISE_MAX_ATTEMPTS) {
                this._raiseTimerId = null;
                return GLib.SOURCE_REMOVE;
            }
            return GLib.SOURCE_CONTINUE;
        });
    }

    _createPills() {
        const pillStyle = [
            'background-color: #ffffff;',
            'color: #374151;',
            'border: 1px solid rgba(0, 0, 0, 0.14);',
            'border-radius: 20px;',
            'padding: 8px 18px;',
            'font-size: 14px;',
            'font-weight: 600;',
            'box-shadow: 0 4px 16px rgba(0, 0, 0, 0.16);',
        ].join(' ');

        const box = new St.BoxLayout({
            style: 'spacing: 8px;',
            reactive: true,
        });

        const backBtn = new St.Button({
            label: '← Back',
            reactive: true,
            can_focus: false,
            style: pillStyle,
        });

        const kbdBtn = new St.Button({
            label: '⌨ Keyboard',
            reactive: true,
            can_focus: false,
            style: pillStyle,
        });

        box.add_child(backBtn);
        box.add_child(kbdBtn);

        const home = this._getHomePosition();
        box.set_position(home.x, home.y);
        box.hide();
        Main.layoutManager.addTopChrome(box, {affectsStruts: false, trackFullscreen: false});

        const attachDragOrClick = (btn, onClick) => {
            let dragState = null;

            const moveTo = (ex, ey) => {
                if (!dragState) return;
                const dx = ex - dragState.startX;
                const dy = ey - dragState.startY;
                if (!dragState.dragging && Math.hypot(dx, dy) > DRAG_THRESHOLD_PX) {
                    dragState.dragging = true;
                }
                if (!dragState.dragging) return;
                const mon = Main.layoutManager.primaryMonitor;
                const maxX = mon ? mon.x + mon.width - box.width : 1680;
                const maxY = mon ? mon.y + mon.height - box.height : 1020;
                const minX = mon ? mon.x : 0;
                const minY = mon ? mon.y : 0;
                box.set_position(
                    Math.max(minX, Math.min(maxX, Math.round(dragState.boxStartX + dx))),
                    Math.max(minY, Math.min(maxY, Math.round(dragState.boxStartY + dy)))
                );
            };

            const startDrag = (event, touchSeq) => {
                this._clearReturnTimer();
                box.remove_all_transitions();
                this._dismissGrab();
                const [startX, startY] = event.get_coords();
                const [boxStartX, boxStartY] = box.get_position();
                dragState = {startX, startY, boxStartX, boxStartY, touchSeq, dragging: false};
                this._grab = global.stage.grab(btn);
            };

            const endDrag = (cancelled) => {
                if (!dragState) return;
                const wasDragging = dragState.dragging;
                dragState = null;
                this._dismissGrab();
                if (wasDragging) {
                    this._scheduleReturn();
                } else {
                    if (!cancelled) onClick();
                    const h = this._getHomePosition();
                    const [cx, cy] = box.get_position();
                    if (cx !== h.x || cy !== h.y) {
                        this._scheduleReturn();
                    }
                }
            };

            btn.connect('button-press-event', (_actor, event) => {
                if (event.get_button() !== 1) return Clutter.EVENT_PROPAGATE;
                startDrag(event, null);
                return Clutter.EVENT_STOP;
            });

            btn.connect('motion-event', (_actor, event) => {
                if (!dragState || dragState.touchSeq) return Clutter.EVENT_PROPAGATE;
                const [ex, ey] = event.get_coords();
                moveTo(ex, ey);
                return Clutter.EVENT_STOP;
            });

            btn.connect('button-release-event', () => {
                if (!dragState || dragState.touchSeq) return Clutter.EVENT_PROPAGATE;
                endDrag(false);
                return Clutter.EVENT_STOP;
            });

            btn.connect('touch-event', (_actor, event) => {
                const t = event.type();
                if (t === Clutter.EventType.TOUCH_BEGIN) {
                    startDrag(event, event.get_event_sequence());
                    return Clutter.EVENT_STOP;
                }
                if (!dragState || !dragState.touchSeq) return Clutter.EVENT_PROPAGATE;
                if (event.get_event_sequence() !== dragState.touchSeq) return Clutter.EVENT_PROPAGATE;
                if (t === Clutter.EventType.TOUCH_UPDATE) {
                    const [ex, ey] = event.get_coords();
                    moveTo(ex, ey);
                    return Clutter.EVENT_STOP;
                }
                if (t === Clutter.EventType.TOUCH_END || t === Clutter.EventType.TOUCH_CANCEL) {
                    endDrag(t === Clutter.EventType.TOUCH_CANCEL);
                    return Clutter.EVENT_STOP;
                }
                return Clutter.EVENT_PROPAGATE;
            });
        };

        attachDragOrClick(backBtn, () => this._returnToApp());
        attachDragOrClick(kbdBtn, () => this._toggleKeyboard());

        this._pillBox = box;
    }

    _syncPills() {
        if (!this._pillBox) return;
        const extWin = this._getActiveExternalWindow();
        let changed = false;
        if (extWin) {
            if (!this._pillBox.visible) {
                this._pillBox.show();
                changed = true;
            }
            try {
                Main.uiGroup.set_child_above_sibling(this._pillBox, null);
            } catch (_e) {
                // ignore if parent changed during disable
            }
            if (changed || extWin.is_fullscreen?.()) {
                Main.layoutManager._queueUpdateRegions?.();
            }
        } else {
            this._clearReturnTimer();
            this._dismissGrab();
            const home = this._getHomePosition();
            this._pillBox.set_position(home.x, home.y);
            if (this._pillBox.visible) {
                this._pillBox.hide();
                Main.layoutManager._queueUpdateRegions?.();
            }
        }
        const cls = extWin ? (extWin.get_wm_class() || '') : '';
        const title = extWin ? (extWin.get_title() || '').slice(0, 48) : '';
        const fs = extWin ? Boolean(extWin.is_fullscreen?.()) : false;
        const state = `visible=${this._pillBox.visible} cls=${cls} title=${JSON.stringify(title)} fullscreen=${fs} unredir=${this._unredirectDisabled}`;
        if (state !== this._lastPillLog) {
            this._lastPillLog = state;
            console.log(`[kiosk-topbar] pill ${state}`);
        }
    }

    _returnToApp() {
        const extWin = this._getActiveExternalWindow();
        if (extWin) {
            const cls = (extWin.get_wm_class() || '').toLowerCase();
            if (cls.includes('gnome-control-center')) {
                extWin.delete(global.get_current_time());
            } else {
                // Minimize calling PWAs / OpenBubbles / Waydroid so they stay alive
                // in the background to receive incoming calls.
                extWin.minimize();
            }
        }
        for (const actor of global.get_window_actors()) {
            const w = actor.meta_window;
            if (!w) continue;
            if (this._isOpenSkyLight(w)) {
                w.unminimize();
                w.activate(global.get_current_time());
                break;
            }
        }
        this._syncPills();
    }

    disable() {
        this._clearReturnTimer();
        this._clearRaiseTimer();
        if (this._watchdogId) {
            GLib.source_remove(this._watchdogId);
            this._watchdogId = null;
        }
        this._dismissGrab();
        for (const id of this._signals) {
            try {
                global.display.disconnect(id);
            } catch (_e) {
                // ignore
            }
        }
        this._signals = [];
        for (const id of this._wmSignals) {
            try {
                global.window_manager.disconnect(id);
            } catch (_e) {
                // ignore
            }
        }
        this._wmSignals = [];
        if (this._panelShowId) {
            Main.layoutManager.panelBox.disconnect(this._panelShowId);
            this._panelShowId = null;
        }
        if (this._monitor && this._monitorId) {
            this._monitor.disconnect(this._monitorId);
            this._monitor.cancel();
            this._monitorId = null;
            this._monitor = null;
        }
        if (this._pillBox) {
            Main.layoutManager.removeChrome(this._pillBox);
            this._pillBox.destroy();
            this._pillBox = null;
        }
        Main.layoutManager.panelBox.set_height(-1);
        Main.layoutManager.panelBox.show();
        Main.layoutManager.removeChrome(Main.layoutManager.panelBox);
        Main.layoutManager.addChrome(Main.layoutManager.panelBox, {
            affectsStruts: true,
            trackFullscreen: true,
        });
        try {
            if (this._unredirectDisabled === 'compositor') {
                global.compositor?.enable_unredirect?.();
            } else if (this._unredirectDisabled === 'legacy') {
                Meta.enable_unredirect_for_display?.(global.display);
            }
        } catch (e) {
            console.log('[kiosk-topbar] enable_unredirect failed:', e);
        }
        this._unredirectDisabled = null;
        Main.layoutManager._queueUpdateRegions?.();
    }
}
