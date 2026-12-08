// Where ticking a box off gets the short animation (modules/ui/motion.ts marks
// the box with TASK_TICKED_ATTR; app/globals.css animates it): My tasks'
// rows and cards and the start page's task widget.
export const TASK_TICK_SURFACES = ".my-tasks-group li, .my-task-card, .home-tasks li";
export const TASK_TICKED_ATTR = "data-ticked";
