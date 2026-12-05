import { create } from "zustand";

export interface DraggingCam {
  readonly camsId: string;
  readonly camId: string;
}

interface CamDragState {
  draggingCam: DraggingCam | null;
  startCamDrag: (camsId: string, camId: string) => void;
  endCamDrag: () => void;
}

export const useCamDragStore = create<CamDragState>((set) => ({
  draggingCam: null,
  startCamDrag: (camsId, camId) => set({ draggingCam: { camsId, camId } }),
  endCamDrag: () => set({ draggingCam: null }),
}));
