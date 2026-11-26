import React, { useState, useEffect } from "react";
import { Outlet, useLocation } from "react-router-dom";
import Navbar from "./Navbar";
import Sidebar from "./Sidebar";
import ActivityTracker from "./ActivityTracker";
import { SocketProvider } from "../context/SocketContext";

const Layout = () => {
    const [sidebarOpen, setSidebarOpen] = useState(false);
    const location = useLocation();
    const isInbox = location.pathname.startsWith("/inbox");

    useEffect(() => {
        if (location.pathname && location.pathname !== "/login" && location.pathname !== "/unauthorized") {
            try {
                sessionStorage.setItem("last_active_route", location.pathname + location.search);
            } catch {}
        }
    }, [location.pathname, location.search]);

    return (
        <SocketProvider>
            <ActivityTracker />
            <div className="flex h-screen overflow-hidden bg-[#F8FAFC]">
                {/* Sidebar with mobile toggle classes */}
                <div className={`fixed inset-y-0 left-0 transform ${sidebarOpen ? "translate-x-0" : "-translate-x-full"} lg:translate-x-0 lg:static transition-transform duration-300 ease-in-out z-50 shrink-0`}>
                    <Sidebar onClose={() => setSidebarOpen(false)} />
                </div>

                {/* Mobile Sidebar Overlay mask */}
                {sidebarOpen && (
                    <div 
                        onClick={() => setSidebarOpen(false)}
                        className="fixed inset-0 bg-black/40 backdrop-blur-sm z-40 lg:hidden transition-opacity"
                    />
                )}

                {/* Main content viewport */}
                <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
                    <Navbar onToggleSidebar={() => setSidebarOpen(!sidebarOpen)} />

                    {isInbox ? (
                        <main className="flex-1 min-w-0 overflow-hidden bg-white flex flex-col">
                            <Outlet />
                        </main>
                    ) : (
                        <main className="flex-1 overflow-y-auto min-w-0 bg-[#F8FAFC]">
                            <div className="max-w-[1600px] mx-auto p-3.5 sm:p-5 lg:p-7 space-y-4 sm:space-y-6 w-full">
                                <Outlet />
                            </div>
                        </main>
                    )}
                </div>
            </div>
        </SocketProvider>
    );
};

export default Layout;