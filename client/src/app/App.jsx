import React, { useEffect, useState } from "react";
import HubMap from "../components/HubMap/HubMap";
import { fetchHubs } from "../services/hubService";

export default function App() {
  const [hubs, setHubs] = useState([]);

  useEffect(() => {
    fetchHubs().then((res) => {
      if (res.status === "success") setHubs(res.data);
    });
  }, []);

  return (
    <div style={{ width: "100vw", height: "100vh" }}>
      <HubMap hubs={hubs} onSelectHub={(hub) => console.log("Đã chọn:", hub)} />
    </div>
  );
}
